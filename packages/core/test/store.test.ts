import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TraceStore } from '../src/store.js';

const sample = (over: any = {}) => ({
  prompt: 'hello',
  model: 'gpt-4o-mini',
  output: 'hi',
  tokens: { prompt: 10, completion: 5, total: 15 },
  cost: 0.001,
  latencyMs: 120,
  tags: ['demo'],
  project: 'proj-a',
  createdAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

describe('TraceStore', () => {
  let store: TraceStore;
  beforeEach(() => { store = new TraceStore(':memory:'); });
  afterEach(() => { store.close(); });

  it('inserts and retrieves a trace', () => {
    const t = store.insert(sample());
    expect(t.id).toBeTruthy();
    const got = store.get(t.id);
    expect(got?.prompt).toBe('hello');
    expect(got?.tags).toEqual(['demo']);
  });

  it('persists to a file-backed db', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pt-store-'));
    const path = join(dir, 'traces.db');
    const s1 = new TraceStore(path);
    const t = s1.insert(sample());
    s1.close();
    const s2 = new TraceStore(path);
    expect(s2.get(t.id)?.model).toBe('gpt-4o-mini');
    s2.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('filters by tag, model, failure and date range', () => {
    store.insert(sample({ id: 'a', tags: ['x', 'y'], createdAt: '2026-12-01T10:00:00.000Z' }));
    store.insert(sample({ id: 'b', tags: ['x'], model: 'claude-3', failureReason: 'timeout', createdAt: '2026-12-02T10:00:00.000Z' }));
    store.insert(sample({ id: 'c', tags: ['z'], createdAt: '2026-12-03T10:00:00.000Z' }));

    expect(store.list({ tag: 'x' }).map(t => t.id).sort()).toEqual(['a', 'b']);
    expect(store.list({ model: 'claude-3' }).map(t => t.id)).toEqual(['b']);
    expect(store.list({ failure: 'timeout' }).map(t => t.id)).toEqual(['b']);
    expect(store.list({ failure: null }).map(t => t.id).sort()).toEqual(['a', 'c']);
    expect(store.list({ from: '2026-12-02T00:00:00.000Z' }).map(t => t.id).sort()).toEqual(['b', 'c']);
    expect(store.list({ to: '2026-12-01T12:00:00.000Z' }).map(t => t.id)).toEqual(['a']);
    expect(store.count({ tag: 'x' })).toBe(2);
  });

  it('updates and deletes', () => {
    const t = store.insert(sample());
    const updated = store.update(t.id, { output: 'changed', tags: ['new'] });
    expect(updated?.output).toBe('changed');
    expect(updated?.tags).toEqual(['new']);
    expect(store.delete(t.id)).toBe(true);
    expect(store.get(t.id)).toBeNull();
  });

  it('lists distinct models and tags', () => {
    store.insert(sample({ model: 'm1', tags: ['a', 'b'] }));
    store.insert(sample({ model: 'm2', tags: ['b', 'c'] }));
    expect(store.distinctModels()).toEqual(['m1', 'm2']);
    expect(store.distinctTags()).toEqual(['a', 'b', 'c']);
  });

  it('paginates with limit/offset', () => {
    for (let i = 0; i < 5; i++) store.insert(sample({ createdAt: `2026-12-0${i + 1}T10:00:00.000Z` }));
    const page = store.list({ limit: 2, offset: 1, order: 'asc' });
    expect(page).toHaveLength(2);
    expect(page[0].createdAt).toBe('2026-12-02T10:00:00.000Z');
  });
});
