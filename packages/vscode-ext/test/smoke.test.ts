import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TraceStore } from '@prompttrace/core';
import { activate, deactivate } from '../src/extension.js';
import { listTraceItems, totalSpend, costBadgeText, traceDetailMarkdown, formatCost } from '../src/panel.js';

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pt-ext-'));
  dbPath = join(dir, 'traces.db');
  const store = new TraceStore(dbPath);
  store.insert({ prompt: 'hello', model: 'gpt-4o', params: {}, tools: [], output: 'hi', tokens: { prompt: 10, completion: 5, total: 15 }, cost: 0.001, latencyMs: 100, failureReason: null, tags: ['demo'], project: 'demo' });
  store.insert({ prompt: 'fail', model: 'gpt-4o', params: {}, tools: [], output: null, tokens: null, cost: null, latencyMs: 50, failureReason: 'timeout', tags: [], project: 'demo' });
  store.close();
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('panel helpers', () => {
  it('lists trace items and computes totals', () => {
    const store = new TraceStore(dbPath);
    const items = listTraceItems(store);
    expect(items.length).toBe(2);
    expect(totalSpend(store)).toBeCloseTo(0.001);
    expect(costBadgeText(store)).toContain('$0.0010');
    expect(formatCost(null)).toBe('—');
    store.close();
  });
  it('renders detail markdown', () => {
    const store = new TraceStore(dbPath);
    const t = store.list({ limit: 1 })[0];
    const md = traceDetailMarkdown(t);
    expect(md).toContain('# Trace');
    expect(md).toContain('gpt-4o');
    store.close();
  });
});

describe('extension activation', () => {
  it('activates and registers commands without throwing', () => {
    (globalThis as any).__ptConfig = { dbPath };
    const ctx = { subscriptions: [] as { dispose(): unknown }[], globalState: { get: () => undefined, update: async () => {} } };
    expect(() => activate(ctx)).not.toThrow();
    expect(ctx.subscriptions.length).toBeGreaterThan(0);
    expect(() => deactivate()).not.toThrow();
    delete (globalThis as any).__ptConfig;
  });
  it('falls back to globalState when workspace config is unset', () => {
    delete (globalThis as any).__ptConfig;
    const ctx = { subscriptions: [] as { dispose(): unknown }[], globalState: { get: () => dbPath, update: async () => {} } };
    expect(() => activate(ctx)).not.toThrow();
  });
});
