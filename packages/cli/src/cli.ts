import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { TraceStore, Trace, NewTrace, replay, costFor, lookupPricing, DEFAULT_PRICING, checkBudget } from '@prompttrace/core';

export interface CliIO {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  stdin: () => Promise<string>;
}

const defaultIO: CliIO = {
  stdout: (s) => process.stdout.write(s + '\n'),
  stderr: (s) => process.stderr.write(s + '\n'),
  stdin: () => new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(data));
  }),
};

export interface ParsedArgs {
  _: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const _: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq >= 0) { flags[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i++; }
    } else _.push(a);
  }
  return { _, flags };
}

function getDbPath(flags: Record<string, string | boolean>): string {
  const v = flags.db ?? process.env.PROMPTTRACE_DB;
  return typeof v === 'string' ? v : '.prompttrace.db';
}

function flagStr(flags: Record<string, string | boolean>, k: string): string | undefined {
  const v = flags[k];
  return typeof v === 'string' ? v : undefined;
}

function flagList(flags: Record<string, string | boolean>, k: string): string[] | undefined {
  const v = flagStr(flags, k);
  if (!v) return undefined;
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

function fmtCost(c: number | null): string { return c === null ? '-' : `$${c.toFixed(6)}`; }
function fmtMs(ms: number | null): string { return ms === null ? '-' : `${ms.toFixed(1)}ms`; }

function traceToJson(t: Trace) {
  return {
    id: t.id, prompt: t.prompt, model: t.model, params: t.params, tools: t.tools,
    output: t.output, tokens: t.tokens, cost: t.cost, latencyMs: t.latencyMs,
    failureReason: t.failureReason, failureDetail: t.failureDetail,
    tags: t.tags, project: t.project, promptVersion: t.promptVersion,
    createdAt: t.createdAt, updatedAt: t.updatedAt,
  };
}

function printTable(io: CliIO, traces: Trace[]) {
  if (traces.length === 0) { io.stdout('(no traces)'); return; }
  const rows = traces.map((t) => [
    t.id.slice(0, 8), t.model, t.failureReason ?? 'ok', fmtCost(t.cost), fmtMs(t.latencyMs),
    (t.tags ?? []).join(','), t.createdAt.slice(0, 19).replace('T', ' '),
  ]);
  const headers = ['ID', 'MODEL', 'STATUS', 'COST', 'LATENCY', 'TAGS', 'CREATED'];
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
  io.stdout(line(headers));
  io.stdout(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of rows) io.stdout(line(r));
  io.stdout(`\n${traces.length} trace(s)`);
}

async function cmdCapture(io: CliIO, flags: Record<string, string | boolean>): Promise<number> {
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const model = flagStr(flags, 'model');
    const prompt = flagStr(flags, 'prompt') ?? (await io.stdin()).trim();
    if (!model) { io.stderr('error: --model is required'); return 2; }
    if (!prompt) { io.stderr('error: --prompt is required (or pipe prompt on stdin)'); return 2; }
    const output = flagStr(flags, 'output') ?? null;
    const tokensRaw = flagStr(flags, 'tokens');
    let tokens = null;
    if (tokensRaw) {
      const [p, c] = tokensRaw.split(',').map((s) => parseInt(s.trim(), 10));
      if (Number.isFinite(p) && Number.isFinite(c)) tokens = { prompt: p, completion: c, total: p + c };
    }
    let cost = flagStr(flags, 'cost') ? parseFloat(flagStr(flags, 'cost')!) : null;
    if (cost === null && tokens) cost = costFor(tokens, model);
    const latencyMs = flagStr(flags, 'latency') ? parseFloat(flagStr(flags, 'latency')!) : null;
    const failure = flagStr(flags, 'failure') ?? null;
    const failureDetail = flagStr(flags, 'failure-detail') ?? null;
    const paramsRaw = flagStr(flags, 'params');
    let params: any = {};
    if (paramsRaw) { try { params = JSON.parse(paramsRaw); } catch { io.stderr('error: --params must be valid JSON'); return 2; } }
    const input: NewTrace = {
      prompt, model, params,
      output, tokens, cost, latencyMs,
      failureReason: failure as any, failureDetail,
      tags: flagList(flags, 'tags') ?? [],
      project: flagStr(flags, 'project') ?? null,
      promptVersion: flagStr(flags, 'prompt-version') ?? null,
      tools: [],
    };
    const saved = store.insert(input);
    if (flags.json) io.stdout(JSON.stringify(traceToJson(saved), null, 2));
    else io.stdout(`captured trace ${saved.id} (${saved.model})`);
    return 0;
  } finally { store.close(); }
}

async function cmdList(io: CliIO, flags: Record<string, string | boolean>): Promise<number> {
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const traces = store.list({
      tag: flagStr(flags, 'tag'),
      model: flagStr(flags, 'model'),
      failure: flagStr(flags, 'failure') ?? (flags.ok ? null : undefined),
      project: flagStr(flags, 'project'),
      promptVersion: flagStr(flags, 'prompt-version'),
      from: flagStr(flags, 'from'),
      to: flagStr(flags, 'to'),
      limit: flagStr(flags, 'limit') ? parseInt(flagStr(flags, 'limit')!, 10) : undefined,
      offset: flagStr(flags, 'offset') ? parseInt(flagStr(flags, 'offset')!, 10) : undefined,
      order: 'desc',
    });
    if (flags.json) io.stdout(JSON.stringify(traces.map(traceToJson), null, 2));
    else printTable(io, traces);
    return 0;
  } finally { store.close(); }
}

async function cmdShow(io: CliIO, args: string[], flags: Record<string, string | boolean>): Promise<number> {
  const id = args[0];
  if (!id) { io.stderr('error: show <id>'); return 2; }
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const t = store.get(id) ?? store.list({ limit: 1000 }).find((x) => x.id.startsWith(id)) ?? null;
    if (!t) { io.stderr(`trace not found: ${id}`); return 1; }
    if (flags.json) { io.stdout(JSON.stringify(traceToJson(t), null, 2)); return 0; }
    io.stdout(`id:            ${t.id}`);
    io.stdout(`model:         ${t.model}`);
    io.stdout(`status:        ${t.failureReason ?? 'ok'}${t.failureDetail ? ' — ' + t.failureDetail : ''}`);
    io.stdout(`cost:          ${fmtCost(t.cost)}`);
    io.stdout(`latency:       ${fmtMs(t.latencyMs)}`);
    io.stdout(`tokens:        ${t.tokens ? `${t.tokens.total} (in ${t.tokens.prompt} / out ${t.tokens.completion})` : '-'}`);
    io.stdout(`tags:          ${t.tags.join(', ') || '-'}`);
    io.stdout(`project:       ${t.project ?? '-'}`);
    io.stdout(`promptVersion: ${t.promptVersion ?? '-'}`);
    io.stdout(`created:       ${t.createdAt}`);
    io.stdout(`updated:       ${t.updatedAt}`);
    io.stdout(`params:        ${JSON.stringify(t.params)}`);
    io.stdout(`tools:         ${t.tools.length ? t.tools.map((x) => x.name).join(', ') : '-'}`);
    io.stdout('--- prompt ---');
    io.stdout(t.prompt);
    io.stdout('--- output ---');
    io.stdout(t.output ?? '(none)');
    return 0;
  } finally { store.close(); }
}

async function cmdReplay(io: CliIO, args: string[], flags: Record<string, string | boolean>): Promise<number> {
  const id = args[0];
  if (!id) { io.stderr('error: replay <id>'); return 2; }
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const original = store.get(id) ?? store.list({ limit: 1000 }).find((x) => x.id.startsWith(id)) ?? null;
    if (!original) { io.stderr(`trace not found: ${id}`); return 1; }
    const replayedOutput = flagStr(flags, 'output');
    const replayedCostRaw = flagStr(flags, 'cost');
    const replayedLatencyRaw = flagStr(flags, 'latency');
    const replayedTokensRaw = flagStr(flags, 'tokens');
    const hasReal = replayedOutput !== undefined || replayedCostRaw !== undefined || replayedLatencyRaw !== undefined || replayedTokensRaw !== undefined;
    const replayed: { output?: string; tokens?: { prompt: number; completion: number; total: number }; cost?: number; latencyMs?: number } = {};
    if (replayedOutput !== undefined) replayed.output = replayedOutput;
    if (replayedCostRaw !== undefined) {
      const c = Number(replayedCostRaw);
      if (!Number.isFinite(c) || c < 0) { io.stderr('error: --cost must be a non-negative number'); return 2; }
      replayed.cost = c;
    }
    if (replayedLatencyRaw !== undefined) {
      const l = Number(replayedLatencyRaw);
      if (!Number.isFinite(l) || l < 0) { io.stderr('error: --latency must be a non-negative number (ms)'); return 2; }
      replayed.latencyMs = l;
    }
    if (replayedTokensRaw !== undefined) {
      const parts = replayedTokensRaw.split(',').map((x) => Number(x.trim()));
      if (parts.length === 1 && Number.isFinite(parts[0]) && parts[0] >= 0) {
        replayed.tokens = { prompt: 0, completion: 0, total: parts[0] };
      } else if (parts.length === 2 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
        replayed.tokens = { prompt: parts[0], completion: parts[1], total: parts[0] + parts[1] };
      } else { io.stderr('error: --tokens must be <total> or <prompt>,<completion>'); return 2; }
    }
    const stubOutput = replayedOutput ?? original.output ?? '';
    const result = await replay(store, original.id, async () => stubOutput, { replayed: hasReal ? replayed : undefined });
    if (flags.json) io.stdout(JSON.stringify(result, (k, v) => k === 'trace' ? undefined : v, 2));
    else {
      io.stdout(`replay of ${original.id}${hasReal ? '' : ' (stub: no real replayed output/tokens/cost provided — pass --output/--tokens/--cost/--latency)'}`);
      io.stdout(`output match:  ${result.outputMatch}`);
      if (result.outputDiff) io.stdout(`diff:\n${result.outputDiff}`);
      io.stdout(`cost delta:    ${result.costDelta === null ? '-' : result.costDelta.toFixed(6)}`);
      io.stdout(`latency delta: ${result.latencyDelta === null ? '-' : result.latencyDelta.toFixed(1) + 'ms'}`);
      io.stdout(`tokens delta:  ${result.tokensDelta === null ? '-' : result.tokensDelta}`);
      io.stdout(`failure:       ${result.failureReason ?? 'ok'}`);
    }
    return 0;
  } finally { store.close(); }
}

async function cmdImport(io: CliIO, args: string[], flags: Record<string, string | boolean>): Promise<number> {
  const file = args[0] ?? flagStr(flags, 'file');
  if (!file) { io.stderr('error: import <file>'); return 2; }
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const raw = readFileSync(file, 'utf8');
    let count = 0;
    let skipped = 0;
    for (const line of raw.split('\n')) {
      const l = line.trim();
      if (!l) continue;
      const obj = JSON.parse(l);
      if (!obj.id) {
        const { createdAt, updatedAt, ...rest } = obj;
        obj.id = 'imp-' + createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 16);
      }
      if (store.get(obj.id)) { skipped++; continue; }
      store.insert(obj);
      count++;
    }
    io.stdout(`imported ${count} trace(s) from ${file}` + (skipped ? ` (${skipped} duplicate(s) skipped)` : ''));
    return 0;
  } finally { store.close(); }
}

async function cmdExport(io: CliIO, flags: Record<string, string | boolean>): Promise<number> {
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const traces = store.list({
      tag: flagStr(flags, 'tag'), model: flagStr(flags, 'model'),
      failure: flagStr(flags, 'failure'), project: flagStr(flags, 'project'),
      from: flagStr(flags, 'from'), to: flagStr(flags, 'to'),
      order: 'asc',
    });
    const lines = traces.map((t) => JSON.stringify(traceToJson(t))).join('\n');
    const out = flagStr(flags, 'out');
    if (out) { writeFileSync(out, lines + (lines ? '\n' : '')); io.stdout(`exported ${traces.length} trace(s) to ${out}`); }
    else io.stdout(lines);
    return 0;
  } finally { store.close(); }
}

async function cmdGate(io: CliIO, flags: Record<string, string | boolean>): Promise<number> {
  const maxCostRaw = flagStr(flags, 'max-cost');
  if (!maxCostRaw) { io.stderr('error: gate --max-cost <usd>'); return 2; }
  const maxCost = Number(maxCostRaw);
  if (!Number.isFinite(maxCost) || maxCost < 0) { io.stderr('error: --max-cost must be a non-negative number'); return 2; }
  const db = getDbPath(flags);
  const store = new TraceStore(db);
  try {
    const result = checkBudget(store, {
      maxCost,
      project: flagStr(flags, 'project'),
      tag: flagStr(flags, 'tag'),
      from: flagStr(flags, 'from'),
      to: flagStr(flags, 'to'),
    });
    if (flags.json) { io.stdout(JSON.stringify(result, null, 2)); }
    else {
      io.stdout(`budget:   $${result.budget.toFixed(6)}`);
      io.stdout(`spent:    $${result.spent.toFixed(6)} (${result.count} trace(s))`);
      io.stdout(`remaining: $${result.remaining.toFixed(6)}`);
      io.stdout(result.exceeded ? 'GATE: FAIL (over budget)' : 'GATE: PASS');
    }
    return result.exceeded ? 1 : 0;
  } finally { store.close(); }
}

const USAGE = `prompttrace — local-first prompt trace ledger

Usage: prompttrace <command> [options]

Commands:
  capture   Capture a trace (--model --prompt [--output ...])
  list      List traces (--tag --model --failure --project --from --to --limit --offset --json)
  show      Show one trace (<id>)
  replay    Replay a trace (<id>) (--output <new-output> [--tokens <total|prompt,completion>] [--cost <usd>] [--latency <ms>])
  export    Export traces as JSONL (--out <file>)
  import    Import traces from JSONL (<file>)
  gate      CI gate: fail if spend exceeds --max-cost (--project --tag --from --to --json)

Global flags: --db <path> (default: .prompttrace.db or PROMPTTRACE_DB)
`;

export async function main(argv: string[], io: CliIO = defaultIO): Promise<number> {
  const { _, flags } = parseArgs(argv);
  const cmd = _[0];
  const rest = _.slice(1);
  try {
    switch (cmd) {
      case 'capture': return await cmdCapture(io, flags);
      case 'list': return await cmdList(io, flags);
      case 'show': return await cmdShow(io, rest, flags);
      case 'replay': return await cmdReplay(io, rest, flags);
      case 'export': return await cmdExport(io, flags);
      case 'import': return await cmdImport(io, rest, flags);
      case 'gate': return await cmdGate(io, flags);
      case 'help': case '--help': case '-h': case undefined:
        io.stdout(USAGE); return cmd === undefined ? 2 : 0;
      default:
        io.stderr(`unknown command: ${cmd}\n\n${USAGE}`); return 2;
    }
  } catch (err: any) {
    io.stderr(`error: ${err?.message ?? err}`);
    return 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
