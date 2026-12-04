import { randomUUID } from 'node:crypto';
import { Trace, NewTrace, TokenUsage, ToolCall, ModelParams, FailureReason } from './schema.js';
import { TraceStore } from './store.js';

export interface LLMResult {
  output: string;
  tokens?: TokenUsage;
  cost?: number;
  tools?: ToolCall[];
  model?: string;
  params?: ModelParams;
}

export interface TraceOptions {
  model: string;
  prompt: string;
  params?: ModelParams;
  tags?: string[];
  project?: string;
  promptVersion?: string;
  store?: TraceStore;
  /** Optional cost calculator: tokens -> cost in USD. Used when result.cost is absent. */
  costFn?: (tokens: TokenUsage) => number;
  /** Optional failure classifier override. */
  classifyError?: (err: unknown) => { reason: FailureReason; detail: string };
  /** Optional clock for deterministic tests. */
  now?: () => Date;
}

export interface TraceOutcome {
  trace: Trace;
  result: LLMResult | null;
  error: unknown;
}

export function classifyError(err: unknown): { reason: FailureReason; detail: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.toLowerCase();
  if (/timeout|timed out|deadline/.test(m)) return { reason: 'timeout', detail: msg };
  if (/rate.?limit|429|too many requests/.test(m)) return { reason: 'rate-limit', detail: msg };
  if (/parse|json|invalid.*response|malformed/.test(m)) return { reason: 'parse-error', detail: msg };
  if (/budget|insufficient|quota/.test(m)) return { reason: 'budget-exceeded', detail: msg };
  if (/tool/.test(m)) return { reason: 'tool-error', detail: msg };
  if (/model|api|500|503|internal/.test(m)) return { reason: 'model-error', detail: msg };
  return { reason: 'unknown', detail: msg };
}

function normalizeResult(r: unknown): LLMResult {
  if (typeof r === 'string') return { output: r };
  if (r && typeof r === 'object') {
    const o = r as any;
    if (typeof o.output === 'string') return o as LLMResult;
    if (typeof o.text === 'string') return { ...o, output: o.text };
    throw new Error('LLM result must be a string or an object with an output string');
  }
  throw new Error('LLM result must be a string or an object with an output string');
}

export async function trace(
  fn: () => Promise<unknown> | unknown,
  opts: TraceOptions,
): Promise<TraceOutcome> {
  const now = opts.now ?? (() => new Date());
  const start = now().getTime();
  const store = opts.store;
  let result: LLMResult | null = null;
  let error: unknown = null;
  let failureReason: FailureReason | null = null;
  let failureDetail: string | null = null;

  try {
    const raw = await fn();
    result = normalizeResult(raw);
  } catch (err) {
    error = err;
    const cls = (opts.classifyError ?? classifyError)(err);
    failureReason = cls.reason;
    failureDetail = cls.detail;
  }

  const latencyMs = now().getTime() - start;
  const tokens = result?.tokens ?? null;
  let cost = result?.cost ?? null;
  if (cost === null && tokens && opts.costFn) cost = opts.costFn(tokens);

  const input: NewTrace = {
    prompt: opts.prompt,
    model: result?.model ?? opts.model,
    params: result?.params ?? opts.params ?? {},
    tools: result?.tools ?? [],
    output: result?.output ?? null,
    tokens,
    cost,
    latencyMs,
    failureReason,
    failureDetail,
    tags: opts.tags ?? [],
    project: opts.project ?? null,
    promptVersion: opts.promptVersion ?? null,
  };

  let saved: Trace;
  if (store) {
    saved = store.insert(input);
  } else {
    const ts = now().toISOString();
    saved = { id: randomUUID(), createdAt: ts, updatedAt: ts, ...input } as Trace;
  }
  return { trace: saved, result, error };
}
