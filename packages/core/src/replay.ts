import { randomUUID } from 'node:crypto';
import { Trace, TokenUsage, FailureReason } from './schema.js';
import { TraceStore } from './store.js';
import { trace, TraceOptions, TraceOutcome } from './capture.js';

export interface ReplayResult {
  id: string;
  originalId: string;
  replayedAt: string;
  outputMatch: boolean;
  outputDiff: string;
  cost: number | null;
  costDelta: number | null;
  latencyMs: number | null;
  latencyDelta: number | null;
  tokens: TokenUsage | null;
  tokensDelta: number | null;
  failureReason: FailureReason | null;
  trace: Trace;
}

export interface ReplayOverride {
  output?: string;
  tokens?: TokenUsage;
  cost?: number;
  latencyMs?: number;
}

export interface ReplayOptions {
  store?: TraceStore;
  costFn?: (tokens: TokenUsage) => number;
  classifyError?: TraceOptions['classifyError'];
  now?: () => Date;
  tag?: string;
  /** Optional explicit replayed result (e.g. from a real re-run). Overrides what the fn returns. */
  replayed?: ReplayOverride;
}

/** Simple line-based diff: returns lines prefixed with '-' (original), '+' (replayed), ' ' (same). */
export function diffLines(a: string, b: string): string {
  const al = a.split('\n');
  const bl = b.split('\n');
  const out: string[] = [];
  const max = Math.max(al.length, bl.length);
  for (let i = 0; i < max; i++) {
    if (al[i] === bl[i]) out.push(' ' + (al[i] ?? ''));
    else {
      if (al[i] !== undefined) out.push('- ' + al[i]);
      if (bl[i] !== undefined) out.push('+ ' + bl[i]);
    }
  }
  return out.join('\n');
}

export async function replay(
  store: TraceStore,
  id: string,
  fn: () => Promise<unknown> | unknown,
  opts: ReplayOptions = {},
): Promise<ReplayResult> {
  const original = store.get(id);
  if (!original) throw new Error(`Trace not found: ${id}`);
  const now = opts.now ?? (() => new Date());
  const tag = opts.tag ?? 'replay';

  const outcome: TraceOutcome = await trace(fn, {
    model: original.model,
    prompt: original.prompt,
    params: original.params,
    tags: [...original.tags, tag],
    project: original.project ?? undefined,
    promptVersion: original.promptVersion ?? undefined,
    store,
    costFn: opts.costFn,
    classifyError: opts.classifyError,
    now: opts.now,
  });
  let replayed = outcome.trace;
  const ov = opts.replayed;
  if (ov) {
    const patch: Partial<Trace> = {};
    if (ov.output !== undefined) patch.output = ov.output;
    if (ov.tokens !== undefined) patch.tokens = ov.tokens;
    if (ov.cost !== undefined) patch.cost = ov.cost;
    if (ov.latencyMs !== undefined) patch.latencyMs = ov.latencyMs;
    if (Object.keys(patch).length) {
      const updated = store.update(replayed.id, patch);
      if (updated) replayed = updated;
    }
  }

  const outputMatch = original.output === replayed.output;
  const outputDiff = outputMatch ? '' : diffLines(original.output ?? '', replayed.output ?? '');
  const costDelta = original.cost !== null && replayed.cost !== null ? replayed.cost - original.cost : null;
  const latencyDelta = original.latencyMs !== null && replayed.latencyMs !== null ? replayed.latencyMs - original.latencyMs : null;
  const tokensDelta = original.tokens && replayed.tokens ? replayed.tokens.total - original.tokens.total : null;

  const result: ReplayResult = {
    id: randomUUID(),
    originalId: original.id,
    replayedAt: now().toISOString(),
    outputMatch,
    outputDiff,
    cost: replayed.cost,
    costDelta,
    latencyMs: replayed.latencyMs,
    latencyDelta,
    tokens: replayed.tokens,
    tokensDelta,
    failureReason: replayed.failureReason,
    trace: replayed,
  };
  store.insertReplay(result);
  return result;
}
