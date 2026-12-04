import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWebServer } from '../src/server.js';
import { TraceStore } from '@prompttrace/core';

let dir: string;
let server: any;
let port: number;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pt-web-'));
  const db = join(dir, 't.db');
  const store = new TraceStore(db);
  store.insert({ prompt: 'p1', model: 'gpt-4o-mini', output: 'a', cost: 0.001, latencyMs: 10, tags: ['x'], project: 'p', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as any);
  store.insert({ prompt: 'p1', model: 'gpt-4o-mini', output: 'b', cost: 0.002, latencyMs: 20, tags: ['x'], project: 'p', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as any);
  store.insert({ prompt: 'p2', model: 'claude-3-5-haiku', output: null, failureReason: 'rate-limit', failureDetail: '429', tags: ['y'], project: 'p', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as any);
  store.close();
  server = createWebServer({ dbPath: db });
  await server.listen(0);
  port = server.server.address().port;
});

afterAll(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

describe('web server', () => {
  it('serves /api/traces', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/traces`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.total).toBe(3);
    expect(j.traces.length).toBe(3);
  });
  it('serves summary with failure breakdown', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/traces/summary`);
    const j = await r.json();
    expect(j.total).toBe(3);
    expect(j.failures['rate-limit']).toBe(1);
    expect(j.failures['none']).toBe(2);
    expect(j.spendByModel.length).toBe(2);
  });
  it('serves detail and diff', async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/api/traces`)).json();
    const id = list.traces[0].id;
    const r = await fetch(`http://127.0.0.1:${port}/api/traces/${id}/diff`);
    const j = await r.json();
    expect(j.trace.id).toBe(id);
    expect(typeof j.diff).toBe('string');
  });
  it('filters by tag', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/traces?tag=y`);
    const j = await r.json();
    expect(j.total).toBe(1);
  });
});
