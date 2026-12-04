import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TraceStore, spendByModel, spendByTag, spendByProject, diffLines } from '@prompttrace/core';

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(data);
}

function failureBreakdown(traces) {
  const out = {};
  for (const t of traces) {
    const k = t.failureReason ?? 'none';
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export function createWebServer(opts = {}) {
  const dbPath = opts.dbPath ?? process.env.PROMPTTRACE_DB ?? 'prompttrace.db';
  const staticDir = opts.staticDir ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist');
  const store = new TraceStore(dbPath);

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname;

      if (path.startsWith('/api/')) {
        if (path === '/api/traces') {
          const filter = {};
          const tag = url.searchParams.get('tag'); if (tag) filter.tag = tag;
          const model = url.searchParams.get('model'); if (model) filter.model = model;
          const project = url.searchParams.get('project'); if (project) filter.project = project;
          const failure = url.searchParams.get('failure');
          if (failure === 'none') filter.failure = null;
          else if (failure) filter.failure = failure;
          const limit = url.searchParams.get('limit'); if (limit) filter.limit = Number(limit);
          const offset = url.searchParams.get('offset'); if (offset) filter.offset = Number(offset);
          const traces = store.list({ ...filter, order: 'desc' });
          return sendJson(res, 200, { traces, total: store.count(filter) });
        }
        if (path === '/api/traces/summary') {
          const traces = store.list({ order: 'desc' });
          const totalCost = traces.reduce((s, t) => s + (t.cost ?? 0), 0);
          return sendJson(res, 200, {
            total: traces.length,
            totalCost,
            avgLatencyMs: traces.length ? traces.reduce((s, t) => s + (t.latencyMs ?? 0), 0) / traces.length : 0,
            failures: failureBreakdown(traces),
            spendByModel: spendByModel(store),
            spendByTag: spendByTag(store),
            spendByProject: spendByProject(store),
            models: store.distinctModels(),
            tags: store.distinctTags(),
          });
        }
        const m = path.match(/^\/api\/traces\/([^/]+)$/);
        if (m) {
          const t = store.get(decodeURIComponent(m[1]));
          if (!t) return sendJson(res, 404, { error: 'not found' });
          return sendJson(res, 200, t);
        }
        const mr = path.match(/^\/api\/traces\/([^/]+)\/diff$/);
        if (mr) {
          const t = store.get(decodeURIComponent(mr[1]));
          if (!t) return sendJson(res, 404, { error: 'not found' });
          const prior = store.list({ model: t.model, order: 'desc', limit: 10 })
            .find((x) => x.id !== t.id && x.prompt === t.prompt);
          return sendJson(res, 200, {
            trace: t,
            prior: prior ?? null,
            diff: prior ? diffLines(prior.output ?? '', t.output ?? '') : '',
          });
        }
        return sendJson(res, 404, { error: 'not found' });
      }

      let filePath = path === '/' ? '/index.html' : path;
      filePath = normalize(filePath).replace(/^(\.\.[/\\])+/, '');
      const full = join(staticDir, filePath);
      try {
        const data = await readFile(full);
        res.writeHead(200, { 'content-type': MIME[extname(full)] ?? 'application/octet-stream' });
        return res.end(data);
      } catch {
        const data = await readFile(join(staticDir, 'index.html'));
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(data);
      }
    } catch (err) {
      sendJson(res, 500, { error: err?.message ?? 'internal error' });
    }
  });

  return {
    server,
    store,
    listen(port = Number(process.env.PORT ?? 5173)) {
      return new Promise((resolve) => server.listen(port, () => resolve()));
    },
    close() { store.close(); server.close(); },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT ?? 5173);
  const { listen } = createWebServer();
  listen(port).then(() => console.log(`PromptTrace web UI on http://localhost:${port}`));
}
