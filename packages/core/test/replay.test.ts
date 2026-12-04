import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TraceStore } from '../src/store.js';
import { trace } from '../src/capture.js';
import { replay, diffLines } from '../src/replay.js';

let dir: string;
let store: TraceStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pt-replay-'));
  store = new TraceStore(join(dir, 't.db'));
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

describe('diffLines', () => {
  it('marks identical, removed and added lines', () => {
    const d = diffLines('a\nb\nc', 'a\nx\nc');
    expect(d).toContain(' a');
    expect(d).toContain('- b');
    expect(d).toContain('+ x');
  });
});

describe('replay', () => {
  it('re-runs a trace and records replay result', async () => {
    const { trace: orig } = await trace(async () => ({ output: 'hello', tokens: { prompt: 10, completion: 5, total: 15 }, cost: 0.001 }), {
      model: 'gpt-4o', prompt: 'hi', store,
    });
    const res = await replay(store, orig.id, async () => ({ output: 'hello', tokens: { prompt: 10, completion: 5, total: 15 }, cost: 0.001 }));
    expect(res.outputMatch).toBe(true);
    expect(res.costDelta).toBeCloseTo(0);
    expect(res.tokensDelta).toBe(0);
    expect(store.listReplays(orig.id).length).toBe(1);
    expect(store.get(orig.id)).not.toBeNull();
  });

  it('detects output drift and records diff', async () => {
    const { trace: orig } = await trace(async () => 'line1\nline2', { model: 'gpt-4o', prompt: 'p', store });
    const res = await replay(store, orig.id, async () => 'line1\nline2-changed');
    expect(res.outputMatch).toBe(false);
    expect(res.outputDiff).toContain('- line2');
    expect(res.outputDiff).toContain('+ line2-changed');
  });

  it('records failure reason from replayed call', async () => {
    const { trace: orig } = await trace(async () => 'ok', { model: 'gpt-4o', prompt: 'p', store });
    const res = await replay(store, orig.id, async () => { throw new Error('rate limit exceeded'); });
    expect(res.failureReason).toBe('rate-limit');
    expect(res.trace.failureReason).toBe('rate-limit');
  });

  it('throws for unknown trace id', async () => {
    await expect(replay(store, 'nope', async () => 'x')).rejects.toThrow('Trace not found');
  });
});

describe('replay with explicit replayed override', () => {
  it('applies output/tokens/cost/latency overrides and computes deltas', async () => {
    const { trace: orig } = await trace(async () => ({ output: 'a', tokens: { prompt: 10, completion: 5, total: 15 }, cost: 0.001 }), {
      model: 'gpt-4o', prompt: 'p', store,
    });
    const res = await replay(store, orig.id, async () => 'a', {
      replayed: { output: 'b', tokens: { prompt: 12, completion: 7, total: 19 }, cost: 0.002, latencyMs: 123 },
    });
    expect(res.outputMatch).toBe(false);
    expect(res.cost).toBeCloseTo(0.002);
    expect(res.costDelta).toBeCloseTo(0.001);
    expect(res.tokensDelta).toBe(4);
    expect(res.latencyMs).toBe(123);
    expect(res.latencyDelta).not.toBeNull();
  });
});
