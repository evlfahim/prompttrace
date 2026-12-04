import { describe, it, expect } from 'vitest';
import { trace, classifyError } from '../src/capture.js';
import { TraceStore } from '../src/store.js';

describe('classifyError', () => {
  it('classifies common errors', () => {
    expect(classifyError(new Error('request timeout')).reason).toBe('timeout');
    expect(classifyError(new Error('429 Too Many Requests')).reason).toBe('rate-limit');
    expect(classifyError(new Error('invalid JSON response')).reason).toBe('parse-error');
    expect(classifyError(new Error('budget exceeded')).reason).toBe('budget-exceeded');
    expect(classifyError(new Error('tool failed')).reason).toBe('tool-error');
    expect(classifyError(new Error('model unavailable')).reason).toBe('model-error');
    expect(classifyError(new Error('weird')).reason).toBe('unknown');
  });
});

describe('trace', () => {
  it('captures a successful call and persists it', async () => {
    const store = new TraceStore(':memory:');
    const { trace: t, result } = await trace(async () => ({
      output: 'hello',
      tokens: { prompt: 10, completion: 5, total: 15 },
      cost: 0.001,
      tools: [{ name: 'search', input: { q: 'x' }, output: 'y' }],
    }), { model: 'mock-1', prompt: 'hi', store, tags: ['test'], project: 'demo' });
    expect(result?.output).toBe('hello');
    expect(t.output).toBe('hello');
    expect(t.tokens?.total).toBe(15);
    expect(t.cost).toBe(0.001);
    expect(t.failureReason).toBeNull();
    expect(t.tags).toEqual(['test']);
    expect(store.get(t.id)?.output).toBe('hello');
    store.close();
  });

  it('computes cost via costFn when missing', async () => {
    const { trace: t } = await trace(async () => 'ok', {
      model: 'm', prompt: 'p',
      costFn: (tok) => tok.total * 0.0001,
    });
    // string result has no tokens, so cost stays null
    expect(t.cost).toBeNull();
    const { trace: t2 } = await trace(async () => ({ output: 'ok', tokens: { prompt: 2, completion: 3, total: 5 } }), {
      model: 'm', prompt: 'p', costFn: (tok) => tok.total * 0.0001,
    });
    expect(t2.cost).toBeCloseTo(0.0005);
  });

  it('records failure reason and still persists', async () => {
    const store = new TraceStore(':memory:');
    const { trace: t, error } = await trace(async () => { throw new Error('rate limit exceeded'); }, {
      model: 'm', prompt: 'p', store,
    });
    expect(error).toBeInstanceOf(Error);
    expect(t.failureReason).toBe('rate-limit');
    expect(t.output).toBeNull();
    expect(store.get(t.id)?.failureReason).toBe('rate-limit');
    store.close();
  });

  it('uses deterministic clock for latency', async () => {
    let t = 1000;
    const now = () => new Date(t);
    const { trace: tr } = await trace(async () => { t = 1500; return 'x'; }, { model: 'm', prompt: 'p', now });
    expect(tr.latencyMs).toBe(500);
  });
});
