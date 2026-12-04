import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TraceStore } from '../src/store.js';
import {
  DEFAULT_PRICING, lookupPricing, costFor, checkBudget,
  spendByTag, spendByProject, spendByModel, createCostLedger,
} from '../src/cost.js';

let dir: string;
let store: TraceStore;

function seed(store: TraceStore, over: Partial<any> = {}) {
  return store.insert({
    prompt: 'p', model: 'gpt-4o', params: {}, tools: [], output: 'o',
    tokens: { prompt: 1000, completion: 500, total: 1500 },
    cost: 0.01, latencyMs: 100, failureReason: null, failureDetail: null,
    tags: ['a'], project: 'proj-x', promptVersion: null, ...over,
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pt-cost-'));
  store = new TraceStore(join(dir, 't.db'));
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

describe('pricing', () => {
  it('looks up exact and prefix-matched models', () => {
    expect(lookupPricing('gpt-4o')).toEqual(DEFAULT_PRICING['gpt-4o']);
    expect(lookupPricing('gpt-4o-2024-08-06')).toEqual(DEFAULT_PRICING['gpt-4o']);
    expect(lookupPricing('unknown-model')).toBeNull();
  });
  it('computes cost from tokens', () => {
    const c = costFor({ prompt: 1_000_000, completion: 1_000_000, total: 2_000_000 }, 'gpt-4o');
    expect(c).toBeCloseTo(12.5);
    expect(costFor({ prompt: 1, completion: 1, total: 2 }, 'unknown-model')).toBeNull();
  });
});

describe('budget', () => {
  it('checks budget with filter', () => {
    seed(store, { cost: 0.05, project: 'p1', tags: ['x'] });
    seed(store, { cost: 0.03, project: 'p2', tags: ['y'] });
    const r = checkBudget(store, { maxCost: 0.06, project: 'p1' });
    expect(r.spent).toBeCloseTo(0.05);
    expect(r.exceeded).toBe(false);
    expect(r.count).toBe(1);
    const r2 = checkBudget(store, { maxCost: 0.05 });
    expect(r2.exceeded).toBe(true);
  });
});

describe('aggregation', () => {
  it('aggregates by tag, project, model', () => {
    seed(store, { cost: 0.02, tags: ['a', 'b'], project: 'p1', model: 'gpt-4o' });
    seed(store, { cost: 0.03, tags: ['a'], project: 'p1', model: 'gpt-4o-mini' });
    seed(store, { cost: 0.01, tags: ['b'], project: 'p2', model: 'gpt-4o' });
    const byTag = spendByTag(store);
    expect(byTag.find((x) => x.key === 'a')?.spent).toBeCloseTo(0.05);
    expect(byTag.find((x) => x.key === 'b')?.spent).toBeCloseTo(0.03);
    const byProj = spendByProject(store);
    expect(byProj.find((x) => x.key === 'p1')?.spent).toBeCloseTo(0.05);
    const byModel = spendByModel(store);
    expect(byModel.find((x) => x.key === 'gpt-4o')?.spent).toBeCloseTo(0.03);
  });
});

describe('ledger facade', () => {
  it('exposes costFor/budget/aggregates', () => {
    seed(store, { cost: 0.02 });
    const ledger = createCostLedger(store);
    expect(ledger.costFor({ prompt: 1_000_000, completion: 0, total: 1_000_000 }, 'gpt-4o')).toBeCloseTo(2.5);
    expect(ledger.checkBudget({ maxCost: 1 }).count).toBe(1);
    expect(ledger.spendByTag().length).toBe(1);
  });
});
