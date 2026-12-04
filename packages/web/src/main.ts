export function appTitle(): string { return 'PromptTrace'; }

interface Trace { id: string; prompt: string; model: string; output: string | null; cost: number | null; latencyMs: number | null; failureReason: string | null; failureDetail: string | null; tags: string[]; project: string | null; promptVersion: string | null; createdAt: string; tokens: { prompt: number; completion: number; total: number } | null; }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fmtCost = (n: number | null) => n == null ? '—' : `$${n.toFixed(6)}`;
const fmtMs = (n: number | null) => n == null ? '—' : `${Math.round(n)}ms`;

async function api<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

function renderShell() {
  const root = document.getElementById('root')!;
  root.innerHTML = `
    <header><h1>${esc(appTitle())}</h1><div id="summary"></div></header>
    <main>
      <aside>
        <div class="filters">
          <input id="f-tag" placeholder="filter tag" />
          <input id="f-model" placeholder="filter model" />
          <select id="f-failure"><option value="">all failures</option><option value="none">no failure</option><option>timeout</option><option>rate-limit</option><option>parse-error</option><option>budget-exceeded</option><option>tool-error</option><option>model-error</option><option>unknown</option></select>
          <button id="f-apply">Apply</button>
        </div>
        <ul id="trace-list"></ul>
      </aside>
      <section id="detail"><p class="muted">Select a trace</p></section>
      <section id="charts"><h2>Cost by model</h2><div id="model-chart"></div><h2>Failure breakdown</h2><div id="failure-chart"></div></section>
    </main>`;
}

async function loadSummary() {
  const s = await api<any>('/api/traces/summary');
  document.getElementById('summary')!.innerHTML = `
    <span><b>${s.total}</b> traces</span><span><b>$${s.totalCost.toFixed(4)}</b> total</span><span><b>${Math.round(s.avgLatencyMs)}ms</b> avg latency</span>`;
  const maxModel = Math.max(1e-9, ...s.spendByModel.map((x: any) => x.spent));
  document.getElementById('model-chart')!.innerHTML = s.spendByModel.map((x: any) => `
    <div class="bar-row"><span class="bar-label">${esc(x.key)}</span><div class="bar"><div class="bar-fill" style="width:${(x.spent / maxModel) * 100}%"></div></div><span class="bar-val">$${x.spent.toFixed(4)}</span></div>`).join('') || '<p class="muted">No data</p>';
  const maxFail = Math.max(1, ...Object.values(s.failures) as number[]);
  document.getElementById('failure-chart')!.innerHTML = Object.entries(s.failures).map(([k, v]) => `
    <div class="bar-row"><span class="bar-label">${esc(k)}</span><div class="bar"><div class="bar-fill fail" style="width:${((v as number) / maxFail) * 100}%"></div></div><span class="bar-val">${v}</span></div>`).join('');
}

async function loadList() {
  const tag = (document.getElementById('f-tag') as HTMLInputElement).value.trim();
  const model = (document.getElementById('f-model') as HTMLInputElement).value.trim();
  const failure = (document.getElementById('f-failure') as HTMLSelectElement).value;
  const q = new URLSearchParams();
  if (tag) q.set('tag', tag); if (model) q.set('model', model); if (failure) q.set('failure', failure);
  const { traces } = await api<{ traces: Trace[] }>(`/api/traces?${q}`);
  const ul = document.getElementById('trace-list')!;
  ul.innerHTML = traces.map((t) => `<li data-id="${esc(t.id)}"><div class="t-prompt">${esc(t.prompt.slice(0, 80))}</div><div class="t-meta">${esc(t.model)} · ${fmtCost(t.cost)} · ${t.failureReason ? `<span class="fail">${esc(t.failureReason)}</span>` : 'ok'}</div></li>`).join('') || '<li class="muted">No traces</li>';
  ul.querySelectorAll('li[data-id]').forEach((li) => li.addEventListener('click', () => showDetail((li as HTMLElement).dataset.id!)));
}

async function showDetail(id: string) {
  const d = await api<any>(`/api/traces/${encodeURIComponent(id)}/diff`);
  const t = d.trace as Trace;
  const diffHtml = d.diff ? d.diff.split('\n').map((l: string) => `<div class="diff-line ${l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : 'same'}">${esc(l)}</div>`).join('') : '<p class="muted">No prior trace to diff against</p>';
  document.getElementById('detail')!.innerHTML = `
    <h2>${esc(t.model)}</h2>
    <div class="meta">${esc(t.createdAt)} · ${fmtMs(t.latencyMs)} · ${fmtCost(t.cost)} · ${t.tokens ? `${t.tokens.total} tokens` : 'no tokens'}</div>
    ${t.failureReason ? `<div class="fail-box"><b>${esc(t.failureReason)}</b>${t.failureDetail ? ` — ${esc(t.failureDetail)}` : ''}</div>` : ''}
    <h3>Prompt</h3><pre>${esc(t.prompt)}</pre>
    <h3>Output</h3><pre>${esc(t.output ?? '(no output)')}</pre>
    <h3>Diff vs prior</h3><div class="diff">${diffHtml}</div>
    <h3>Tags</h3><div>${t.tags.map((x) => `<span class="tag">${esc(x)}</span>`).join('') || '<span class="muted">none</span>'}</div>
    ${t.project ? `<p>Project: ${esc(t.project)}</p>` : ''}${t.promptVersion ? `<p>Version: ${esc(t.promptVersion)}</p>` : ''}`;
}

async function init() {
  renderShell();
  await loadSummary();
  await loadList();
  document.getElementById('f-apply')!.addEventListener('click', loadList);
}

if (typeof document !== 'undefined') init().catch(console.error);
