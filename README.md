# PromptTrace

Local-first prompt trace ledger. Records every prompt with its model, tools, output, cost and failure reason — and lets you replay any trace deterministically.

## Layout

- `packages/core` — `@prompttrace/core`: framework-agnostic core (schema, store, capture, cost ledger, replay). No UI imports.
- `packages/cli` — `@prompttrace/cli`: `prompttrace` CLI (capture/list/show/replay/export/import/gate).
- `packages/web` — local web UI (thin wrapper around core).
- `packages/vscode-ext` — VS Code extension (thin wrapper around core).

## CLI

```sh
npm run build --workspace=@prompttrace/cli
node packages/cli/bin/prompttrace.js import --db .prompttrace.db packages/cli/fixtures/sample-traces.jsonl
node packages/cli/bin/prompttrace.js list --db .prompttrace.db
node packages/cli/bin/prompttrace.js show --db .prompttrace.db <id>
node packages/cli/bin/prompttrace.js replay --db .prompttrace.db <id>
node packages/cli/bin/prompttrace.js export --db .prompttrace.db --out traces.jsonl
node packages/cli/bin/prompttrace.js gate --db .prompttrace.db --max-cost 1.00
```

`gate` exits 0 when total spend (optionally filtered by `--project`/`--tag`/`--from`/`--to`) is within `--max-cost`, 1 otherwise — suitable for CI gating. `--json` prints the budget check as JSON.

Global flag: `--db <path>` (default `.prompttrace.db` or `$PROMPTTRACE_DB`).

## Web UI

```sh
npm run build --workspace=@prompttrace/core
npm run build --workspace=@prompttrace/web
PROMPTTRACE_DB=.prompttrace.db npm start --workspace=@prompttrace/web
# open http://localhost:5173
```

Dev mode (Vite dev server + API on :5174):

```sh
npm run dev:api --workspace=@prompttrace/web &
npm run dev --workspace=@prompttrace/web
```

The web UI reads the same SQLite store as the CLI. It shows a trace list with tag/model/failure filters, a detail view with prompt/output and a line-based diff against the prior trace with the same prompt+model, a cost-by-model bar chart and a failure-reason breakdown.

## Develop

```sh
npm install
npm test
npm run build
npm run typecheck
```

See SENTRY-PLAN.md for the full roadmap.

## VS Code extension

`packages/vscode-ext` is a thin wrapper around `@prompttrace/core`. It contributes:

- A **PromptTrace** tree view (`prompttrace.traces`) listing recent traces (model, prompt preview, failure icon).
- Commands: `PromptTrace: Show Trace`, `PromptTrace: Replay Trace`, `PromptTrace: Show Costs`, `PromptTrace: Refresh`.
- A status-bar cost badge (`$(graph) PromptTrace: $X.XXXX`) showing total recorded spend; clicking it shows the cost quick-pick.

The extension reads the same SQLite store as the CLI/web UI (default `~/.prompttrace/traces.db`; override via the `prompttrace.dbPath` global setting). To develop:

```bash
npm run build --workspace=packages/vscode-ext
# then press F5 in VS Code (Extension Development Host) or:
code --extensionDevelopmentPath=packages/vscode-ext .
```

Tests run with `npm test --workspace=packages/vscode-ext` (vitest, vscode API mocked).
