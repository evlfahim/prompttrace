# PromptTrace

Local-first prompt trace ledger. Records every prompt with its model, tools, output, cost and failure reason — and lets you replay any trace deterministically.

## Layout

- `packages/core` — `@prompttrace/core`: framework-agnostic core (schema, store, capture, cost ledger, replay). No UI imports.
- `packages/web` — local web UI (thin wrapper around core).
- `packages/vscode-ext` — VS Code extension (thin wrapper around core).

## Develop

```sh
npm install
npm test
npm run build
npm run typecheck
```

See SENTRY-PLAN.md for the full roadmap.
