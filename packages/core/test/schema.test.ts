import { describe, it, expect } from 'vitest';
import { TraceSchema, NewTraceSchema, parseTrace, safeParseTrace, FAILURE_REASONS } from '../src/index.js';

const valid = {
  id: 't-1',
  prompt: 'hello',
  model: 'gpt-4o-mini',
  params: { temperature: 0.7, maxTokens: 100 },
  tools: [{ name: 'search', input: { q: 'x' }, output: 'y', latencyMs: 12 }],
  output: 'world',
  tokens: { prompt: 10, completion: 5, total: 15 },
  cost: 0.001,
  latencyMs: 123,
  failureReason: null,
  failureDetail: null,
  tags: ['prod'],
  project: 'demo',
  promptVersion: 'v1',
  createdAt: '2026-12-04T20:00:00.000Z',
  updatedAt: '2026-12-04T20:00:00.000Z',
};

describe('TraceSchema', () => {
  it('parses a valid trace', () => {
    const t = parseTrace(valid);
    expect(t.id).toBe('t-1');
    expect(t.tokens?.total).toBe(15);
  });
  it('applies defaults for optional fields', () => {
    const t = parseTrace({ id: 't-2', prompt: 'p', model: 'm', createdAt: valid.createdAt, updatedAt: valid.updatedAt });
    expect(t.tools).toEqual([]);
    expect(t.tags).toEqual([]);
    expect(t.params).toEqual({});
    expect(t.output).toBeNull();
  });
  it('rejects missing model', () => {
    expect(safeParseTrace({ ...valid, model: '' }).success).toBe(false);
  });
  it('rejects bad temperature', () => {
    expect(safeParseTrace({ ...valid, params: { temperature: 3 } }).success).toBe(false);
  });
  it('rejects negative cost', () => {
    expect(safeParseTrace({ ...valid, cost: -1 }).success).toBe(false);
  });
  it('rejects unknown failure reason', () => {
    expect(safeParseTrace({ ...valid, failureReason: 'bogus' }).success).toBe(false);
  });
  it('accepts every documented failure reason', () => {
    for (const r of FAILURE_REASONS) {
      expect(safeParseTrace({ ...valid, failureReason: r }).success).toBe(true);
    }
  });
  it('rejects bad timestamp', () => {
    expect(safeParseTrace({ ...valid, createdAt: 'not-a-date' }).success).toBe(false);
  });
});

describe('NewTraceSchema', () => {
  it('allows omitting id/timestamps', () => {
    const n = NewTraceSchema.parse({ prompt: 'p', model: 'm' });
    expect(n.prompt).toBe('p');
  });
});
