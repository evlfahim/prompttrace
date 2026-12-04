# PromptTrace

Local-first prompt trace ledger. Records every prompt with its model, tools, output, cost and failure reason — and lets you replay any trace deterministically, so prompts become auditable and replayable instead of buried in chat logs.

No cloud, no account, no telemetry. Everything lives in a local SQLite database (or JSONL) on your machine.

## Why it is better than chat logs

- **Structured, queryable traces** — every entry is a typed record (prompt, model, params, tools, output, tokens, cost, latency, failure reason, tags, project, prompt version), not a wall of text.
- **Auditable** — JSONL export for audit and CI gating (`prompttrace gate --max-cost`).
- **Replayable** — re-run any trace against the same model/params and diff output, cost and latency.
- **Cost-aware** — per-model pricing table, budgets and spend-by-tag/project/model aggregation.
- **Failure taxonomy** — timeout, rate-limit, parse-error, budget-exceeded, tool-error, model-error, unknown — each with a reason code.
- **Local-first** — runs fully offline; no data leaves the machine.

## Layout

- `packages/core` — `@prompttrace/core`: framework-agnostic core (schema, store, capture wrapper, cost ledger, replay engine). No UI imports.
- `packages/cli` — `@prompttrace/cli`: `prompttrace` CLI (capture/list/show/replay/export/import/gate).
- `packages/web` — local web UI (thin wrapper around core).
- `packages/vscode-ext` — VS Code extension (thin wrapper around core).

## Install & build

```sh
npm install
npm run build
npm test
```

Requires Node >= 20.

## CLI

```sh
npm run build --workspace=@prompttrace/cli
node packages/cli/bin/prompttrace.js import --db .prompttrace.db packages/cli/fixtures/sample-traces.jsonl
node packages/cli/bin/prompttrace.js list --db .prompttrace.db
node packages/cli/bin/prompttrace.js show --db .prompttrace.db <id>
node packages/cli/bin/prompttrace.js replay --db .prompttrace.db <id> --output '<new-output>' --tokens '12,7' --cost 0.002 --latency 150
node packages/cli/bin/prompttrace.js export --db .prompttrace.db --out traces.jsonl
node packages/cli/bin/prompttrace.js gate --db .prompttrace.db --max-cost 1.00
```

Commands:

- `capture` — capture a trace (`--model --prompt [--output ...]`)
- `list` — list traces (`--tag --model --failure --project --from --to --limit --offset --json`)
- `show <id>` — show one trace
- `replay <id>` — replay a trace (`--output <new-output>`, `--tokens <total|prompt,completion>`, `--cost <usd>`, `--latency <ms>`). Without real replayed values the CLI replays against the original output and prints a `stub:` notice.
- `export` — export traces as JSONL (`--out <file>`)
- `import <file>` — import traces from JSONL
- `gate` — CI gate: exit 0 when spend is within `--max-cost`, 1 otherwise, 2 on usage error (`--project --tag --from --to --json`)

Global flag: `--db <path>` (default `.prompttrace.db` or `$PROMPTTRACE_DB`).

## Web UI

```sh
npm run build --workspace=@prompttrace/core
npm run build --workspace=@prompttrace/web
PROMPTTRACE_DB=.prompttrace.db npm start --workspace=@prompttrace/web
# open http://localhost:5173
```

Dev mode (Vite dev server on :5175 + API on :5174):

```sh
npm run dev:api --workspace=@prompttrace/web &
npm run dev --workspace=@prompttrace/web
# open http://localhost:5175
```

Note: the production server (`npm start`) listens on :5173, the Vite dev server on :5175, and the dev API on :5174 — they do not collide.

The web UI reads the same SQLite store as the CLI. It shows a trace list with tag/model/failure filters, a detail view with prompt/output and a line-based diff against the prior trace with the same prompt+model, a cost-by-model bar chart and a failure-reason breakdown.

## VS Code extension

`packages/vscode-ext` is a thin wrapper around `@prompttrace/core`. It contributes:

- A **PromptTrace** tree view (`prompttrace.traces`) listing recent traces (model, prompt preview, failure icon).
- Commands: `PromptTrace: Show Trace`, `PromptTrace: Replay Trace`, `PromptTrace: Show Costs`, `PromptTrace: Refresh`.
- A status-bar cost badge (`$(graph) PromptTrace: $X.XXXX`) showing total recorded spend; clicking it shows the cost quick-pick.

The extension reads the same SQLite store as the CLI/web UI (default `~/.prompttrace/traces.db`). Override via the `prompttrace.dbPath` setting (User/Workspace/Folder — see `packages/vscode-ext/package.json` `contributes.configuration`); the legacy `prompttrace.dbPath` globalState key is still honored as a fallback. To develop:

```bash
npm run build --workspace=packages/vscode-ext
# then press F5 in VS Code (Extension Development Host) or:
code --extensionDevelopmentPath=packages/vscode-ext .
```

Tests run with `npm test --workspace=packages/vscode-ext` (vitest, vscode API mocked).

## Use the core package as a plugin / library

`@prompttrace/core` is framework-agnostic — no UI imports, no globals. It is designed to be embedded in any Node app.

```ts
import { TraceStore, trace, replay, createCostLedger, costFor } from '@prompttrace/core';

const store = new TraceStore('./traces.db'); // or ':memory:'

// Wrap any LLM call — records prompt, model, params, tools, output, tokens, cost, latency, failure reason
const { trace: t, result, error } = await trace(async () => {
  const res = await myLLM({ prompt, model: 'gpt-4o', temperature: 0.7 });
  return { output: res.text, tokens: res.usage, tools: res.toolCalls };
}, {
  model: 'gpt-4o',
  prompt,
  params: { temperature: 0.7 },
  tags: ['prod'],
  project: 'my-app',
  store,
  costFn: (tokens) => costFor(tokens, 'gpt-4o') ?? 0,
});

// Cost ledger
const ledger = createCostLedger(store);
ledger.checkBudget({ maxCost: 5.00, project: 'my-app' });
ledger.spendByModel();
ledger.spendByTag();

// Replay a stored trace against the same model/params
const replayResult = await replay(store, t.id, async () => {
  const res = await myLLM({ prompt, model: t.model, ...t.params });
  return { output: res.text, tokens: res.usage };
});
console.log(replayResult.outputMatch, replayResult.outputDiff, replayResult.costDelta);
```

### Core API surface

- **Schema** (`schema.ts`) — `TraceSchema`, `NewTraceSchema`, `parseTrace`, `safeParseTrace`, `FAILURE_REASONS`, `Trace`, `NewTrace`, `TokenUsage`, `ToolCall`, `ModelParams`, `FailureReason`.
- **Store** (`store.ts`) — `TraceStore` (SQLite via better-sqlite3): `insert`, `get`, `update`, `delete`, `list(filter)`, `count`, `distinctModels`, `distinctTags`, `insertReplay`, `listReplays`. Filters: `tag`, `model`, `failure` (null = no failure), `project`, `promptVersion`, `from`, `to`, `limit`, `offset`, `order`.
- **Capture** (`capture.ts`) — `trace(fn, opts)` wraps any LLM call and persists the trace; `classifyError` maps errors to failure reasons; `LLMResult`, `TraceOptions`, `TraceOutcome`.
- **Cost** (`cost.ts`) — `DEFAULT_PRICING`, `lookupPricing`, `costFor`, `checkBudget`, `spendByTag`, `spendByProject`, `spendByModel`, `createCostLedger`.
- **Replay** (`replay.ts`) — `replay(store, id, fn, opts)` re-runs a trace and diffs output/cost/latency/tokens; `diffLines`; `ReplayResult`.

### Wrapping as a VS Code extension or npm library

- **VS Code extension** — `packages/vscode-ext` is a thin wrapper: it imports `@prompttrace/core` and wires it to the vscode API (tree view, commands, status-bar badge). To wrap your own extension, depend on `@prompttrace/core` and call `TraceStore` / `trace` / `replay` from your activation code — no UI code required.
- **npm library** — `@prompttrace/core` ships as an ESM package with `dist/index.js` + `dist/index.d.ts`. Install it in any Node >= 20 app and import from `@prompttrace/core`. It has no runtime dependencies beyond `better-sqlite3` and `zod`.
- **Cursor / Windsurf** — the extension is a standard VS Code extension (`package.json` with `contributes`), so it works in any VS Code-compatible editor.

## Develop

```sh
npm install
npm test
npm run build
npm run typecheck
```

See SENTRY-PLAN.md for the full roadmap.
