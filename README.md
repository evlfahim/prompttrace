# PromptTrace

Local-first prompt trace ledger. Records every prompt with its model, tools, output, cost and failure reason — and lets you replay any trace deterministically.

## Layout

- `packages/core` — `@prompttrace/core`: framework-agnostic core (schema, store, capture, cost ledger, replay). No UI imports.
- `packages/cli` — `@prompttrace/cli`: `prompttrace` CLI (capture/list/show/replay/export/import).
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
```

Global flag: `--db <path>` (default `.prompttrace.db` or `$PROMPTTRACE_DB`).

## Develop

```sh
npm install
npm test
npm run build
npm run typecheck
```

See SENTRY-PLAN.md for the full roadmap.
