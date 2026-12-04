# PromptTrace

**A local-first prompt trace ledger: record every prompt with its model, tools, output, cost and failure reason — and replay any trace deterministically.**

No cloud, no account, no telemetry. Everything lives in a local SQLite database (or JSONL) on your machine.

![PromptTrace desktop](docs/screenshots/desktop.png)

![PromptTrace mobile](docs/screenshots/mobile.png)

## Why it is better than the alternatives

| Tool | PromptTrace |
| --- | --- |
| **Chat logs** | Every entry is a structured, queryable trace (prompt, model, params, tools, output, tokens, cost, latency, failure reason, tags, project, prompt version) — not a wall of text. |
| **Langfuse / LangSmith** | Runs fully offline with zero accounts and no data leaving the machine; no cloud dashboard to sign up for. |
| **Otellix-style cost middleware** | Captures the full prompt/output/tool chain, not just tokens — plus replay and failure taxonomy. |
| **Spring AI admin** | A single local tool (CLI + web UI + VS Code extension), not a heavyweight platform — with replay built in. |

## Features

- **Local-first trace store** (SQLite via better-sqlite3, or JSONL) — no cloud, no account, no telemetry.
- **Structured trace record** — prompt, model, temperature, tools called, output, tokens, cost, latency, failure reason, tags, project, prompt version.
- **One-line capture wrapper** — `trace(fn, opts)` wraps any LLM call and auto-records the trace.
- **Replay** — re-run a trace against the same model/params and diff output, cost, latency and tokens.
- **Failure taxonomy** — timeout, rate-limit, parse-error, budget-exceeded, tool-error, model-error, unknown — each with a reason code.
- **Cost ledger** — per-model pricing table, budget checks, spend-by-tag/project/model aggregation.
- **Local web UI** — trace list, detail view with prompt/output diff, cost chart, failure breakdown.
- **VS Code extension** — trace panel, replay command, status-bar cost badge.
- **JSONL export/import** — for audit and CI gating (`prompttrace gate --max-cost`).
- **Prompt versioning** — tag prompts and compare versions across traces.

## Install & run

Requires Node >= 20.

```sh
npm install
npm run build
npm test
```

### CLI

```sh
npm run build --workspace=@prompttrace/cli
node packages/cli/bin/prompttrace.js import --db .prompttrace.db packages/cli/fixtures/sample-traces.jsonl
node packages/cli/bin/prompttrace.js list --db .prompttrace.db
node packages/cli/bin/prompttrace.js show --db .prompttrace.db <id>
node packages/cli/bin/prompttrace.js replay --db .prompttrace.db <id> --output '<new-output>' --tokens '12,7' --cost 0.002 --latency 150
node packages/cli/bin/prompttrace.js export --db .prompttrace.db --out traces.jsonl
node packages/cli/bin/prompttrace.js gate --db .prompttrace.db --max-cost 1.00
```

Commands: `capture`, `list`, `show`, `replay`, `export`, `import`, `gate`.

- `capture` — record a trace (reads JSON from stdin or flags)
- `list` — list traces (`--tag --model --failure --project --from --to --limit --offset --json`)
- `show <id>` — show one trace
- `replay <id>` — replay a trace; pass `--output`, `--tokens <prompt,completion>`, `--cost <usd>`, `--latency <ms>` for real replayed values (otherwise prints a stub notice)
- `export` — export traces as JSONL (`--out <file>`)
- `import <file>` — import traces from JSONL (idempotent: dedupes on trace id)
- `gate` — CI gate: exit 0 when spend is within `--max-cost`, 1 otherwise, 2 on usage error (`--project --tag --from --to --json`)

Global flag: `--db <path>` (default `.prompttrace.db` or `$PROMPTTRACE_DB`).

### Web UI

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

### VS Code extension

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

## Tests

```sh
npm test
```

Runs vitest across all workspaces: core (schema/store/capture/cost/replay), CLI (9+ tests), web (smoke), vscode-ext (smoke).

## Develop

```sh
npm install
npm test
npm run build
npm run typecheck
```

See SENTRY-PLAN.md for the full roadmap and CHANGELOG.md for release notes.
