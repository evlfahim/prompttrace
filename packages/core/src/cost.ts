import { TokenUsage } from './schema.js';
import { TraceStore } from './store.js';

/** Per-model pricing in USD per 1M tokens. */
export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
}

export type PricingTable = Record<string, ModelPricing>;

/** Built-in approximate pricing table (USD per 1M tokens). Override via custom table. */
export const DEFAULT_PRICING: PricingTable = {
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10.0 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gpt-4-turbo': { inputPer1M: 10.0, outputPer1M: 30.0 },
  'gpt-3.5-turbo': { inputPer1M: 0.5, outputPer1M: 1.5 },
  'claude-3-5-sonnet': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'claude-3-5-haiku': { inputPer1M: 0.8, outputPer1M: 4.0 },
  'claude-3-opus': { inputPer1M: 15.0, outputPer1M: 75.0 },
  'llama-3-70b': { inputPer1M: 0.9, outputPer1M: 0.9 },
  'llama-3-8b': { inputPer1M: 0.2, outputPer1M: 0.2 },
  'mistral-large': { inputPer1M: 2.0, outputPer1M: 6.0 },
};

/** Resolve pricing for a model, supporting prefix matching (e.g. 'gpt-4o-2024-08-06'). */
export function lookupPricing(model: string, table: PricingTable = DEFAULT_PRICING): ModelPricing | null {
  if (table[model]) return table[model];
  const key = Object.keys(table).find((k) => model === k || model.startsWith(k + '-') || model.startsWith(k));
  return key ? table[key] : null;
}

/** Compute cost in USD for a token usage against a pricing table. Returns null if model unknown. */
export function costFor(tokens: TokenUsage, model: string, table: PricingTable = DEFAULT_PRICING): number | null {
  const p = lookupPricing(model, table);
  if (!p) return null;
  return (tokens.prompt * p.inputPer1M + tokens.completion * p.outputPer1M) / 1_000_000;
}

export interface BudgetCheck {
  budget: number;
  spent: number;
  remaining: number;
  exceeded: boolean;
  count: number;
}

export interface BudgetOptions {
  maxCost: number;
  project?: string;
  tag?: string;
  from?: string;
  to?: string;
}

/** Check whether spend (optionally filtered) is within budget. */
export function checkBudget(store: TraceStore, opts: BudgetOptions): BudgetCheck {
  const traces = store.list({ project: opts.project, tag: opts.tag, from: opts.from, to: opts.to, order: 'asc' });
  const spent = traces.reduce((s, t) => s + (t.cost ?? 0), 0);
  return {
    budget: opts.maxCost,
    spent,
    remaining: opts.maxCost - spent,
    exceeded: spent > opts.maxCost,
    count: traces.length,
  };
}

export interface SpendAggregate {
  key: string;
  spent: number;
  count: number;
  avgCost: number;
}

function aggregate(traces: { cost: number | null }[], keyOf: (t: any) => string | null): SpendAggregate[] {
  const map = new Map<string, { spent: number; count: number }>();
  for (const t of traces as any[]) {
    const k = keyOf(t);
    if (!k) continue;
    const cur = map.get(k) ?? { spent: 0, count: 0 };
    cur.spent += t.cost ?? 0;
    cur.count += 1;
    map.set(k, cur);
  }
  return [...map.entries()]
    .map(([key, v]) => ({ key, spent: v.spent, count: v.count, avgCost: v.count ? v.spent / v.count : 0 }))
    .sort((a, b) => b.spent - a.spent);
}

/** Spend aggregated by tag (a trace with multiple tags counts toward each). */
export function spendByTag(store: TraceStore, filter: { project?: string; from?: string; to?: string } = {}): SpendAggregate[] {
  const traces = store.list({ ...filter, order: 'asc' });
  const map = new Map<string, { spent: number; count: number }>();
  for (const t of traces) {
    for (const tag of t.tags) {
      const cur = map.get(tag) ?? { spent: 0, count: 0 };
      cur.spent += t.cost ?? 0;
      cur.count += 1;
      map.set(tag, cur);
    }
  }
  return [...map.entries()]
    .map(([key, v]) => ({ key, spent: v.spent, count: v.count, avgCost: v.count ? v.spent / v.count : 0 }))
    .sort((a, b) => b.spent - a.spent);
}

/** Spend aggregated by project. */
export function spendByProject(store: TraceStore, filter: { from?: string; to?: string } = {}): SpendAggregate[] {
  const traces = store.list({ ...filter, order: 'asc' });
  return aggregate(traces, (t) => t.project);
}

/** Spend aggregated by model. */
export function spendByModel(store: TraceStore, filter: { project?: string; from?: string; to?: string } = {}): SpendAggregate[] {
  const traces = store.list({ ...filter, order: 'asc' });
  return aggregate(traces, (t) => t.model);
}

export interface CostLedger {
  costFor(tokens: TokenUsage, model: string): number | null;
  checkBudget(opts: BudgetOptions): BudgetCheck;
  spendByTag(filter?: { project?: string; from?: string; to?: string }): SpendAggregate[];
  spendByProject(filter?: { from?: string; to?: string }): SpendAggregate[];
  spendByModel(filter?: { project?: string; from?: string; to?: string }): SpendAggregate[];
}

/** Convenience facade combining a store with a pricing table. */
export function createCostLedger(store: TraceStore, table: PricingTable = DEFAULT_PRICING): CostLedger {
  return {
    costFor: (tokens, model) => costFor(tokens, model, table),
    checkBudget: (opts) => checkBudget(store, opts),
    spendByTag: (filter) => spendByTag(store, filter),
    spendByProject: (filter) => spendByProject(store, filter),
    spendByModel: (filter) => spendByModel(store, filter),
  };
}
