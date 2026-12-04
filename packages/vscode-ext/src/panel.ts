import { Trace, TraceStore } from '@prompttrace/core';

export interface TraceItem {
  id: string;
  label: string;
  description: string;
  detail: string;
  icon: 'ok' | 'fail';
  cost: number | null;
  failureReason: string | null;
}

export function formatCost(cost: number | null): string {
  if (cost === null || cost === undefined) return '—';
  return `$${cost.toFixed(4)}`;
}

export function toTraceItem(t: Trace): TraceItem {
  const fail = !!t.failureReason;
  return {
    id: t.id,
    label: t.model,
    description: `${t.prompt.slice(0, 60).replace(/\n/g, ' ')}${t.prompt.length > 60 ? '…' : ''}`,
    detail: `${formatCost(t.cost)} · ${t.latencyMs !== null ? Math.round(t.latencyMs) + 'ms' : '—'}${fail ? ' · ' + t.failureReason : ''}`,
    icon: fail ? 'fail' : 'ok',
    cost: t.cost,
    failureReason: t.failureReason,
  };
}

export function listTraceItems(store: TraceStore, limit = 50): TraceItem[] {
  return store.list({ limit, order: 'desc' }).map(toTraceItem);
}

export function totalSpend(store: TraceStore): number {
  return store.list({ limit: 10000 }).reduce((sum, t) => sum + (t.cost ?? 0), 0);
}

export function costBadgeText(store: TraceStore): string {
  const total = totalSpend(store);
  return `$(graph) ${formatCost(total)}`;
}

export function traceDetailMarkdown(t: Trace): string {
  const lines: string[] = [
    `# Trace ${t.id.slice(0, 8)}`,
    '',
    `- **Model:** ${t.model}`,
    `- **Cost:** ${formatCost(t.cost)}`,
    `- **Latency:** ${t.latencyMs !== null ? Math.round(t.latencyMs) + 'ms' : '—'}`,
    `- **Tokens:** ${t.tokens ? t.tokens.total : '—'}`,
    `- **Failure:** ${t.failureReason ?? 'none'}${t.failureDetail ? ' — ' + t.failureDetail : ''}`,
    `- **Tags:** ${t.tags.join(', ') || '—'}`,
    `- **Created:** ${t.createdAt}`,
    '',
    '## Prompt',
    '',
    '```',
    t.prompt,
    '```',
    '',
    '## Output',
    '',
    '```',
    t.output ?? '(no output)',
    '```',
  ];
  return lines.join('\n');
}
