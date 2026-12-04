# PromptTrace

> A local-first prompt trace ledger that records every prompt with its model, tools, output, cost and failure reason — and lets you replay any trace deterministically, so prompts become auditable and replayable instead of buried in chat logs.

Task: PromptTrace: local-first prompt trace that links prompt, model, tools, output, cost and failure reason; better than chat logs by making prompts auditable and replayable #productivity #vscode #web _(idea from Jarvis)_

## Why it is better than what exists
- Langfuse/LangSmith-style cloud dashboards: PromptTrace runs fully offline with zero accounts and no data leaving the machine
- Chat logs: every entry is a structured, queryable trace with cost and failure reason, not a wall of text
- Otellix-style cost middleware: PromptTrace also captures the prompt/output/tool chain, not just tokens
- Spring AI admin: PromptTrace is a single local tool rather than a heavyweight platform, with replay built in

## Features
- Local-first trace store (SQLite/JSONL) — no cloud, no account, no telemetry
- Structured trace record: prompt, model, temperature, tools called, output, tokens, cost, latency, failure reason
- One-line SDK/CLI wrapper (wrap any LLM call) to auto-capture traces
- Replay: re-run a trace against the same model/params and diff output, cost and latency
- Failure taxonomy: timeout, rate-limit, parse error, budget exceeded, tool error — each with a reason code
- Cost ledger with per-model pricing table, budgets and spend-by-project/tag
- Web UI (local): trace list, detail view with prompt/output diff, cost chart, failure breakdown
- VS Code extension: trace panel, replay button, cost badge in status bar
- Export/import traces as JSONL for audit and CI gating
- Prompt versioning: tag prompts and compare versions across traces

## Stack
TypeScript/Node (local CLI + local web UI via Vite/React or plain HTML, SQLite via better-sqlite3), VS Code extension in TypeScript

## Becoming a plugin
Core logic (trace store, capture wrapper, replay engine, cost ledger) lives in a framework-agnostic @prompttrace/core package with no UI imports; the VS Code extension and the web UI are thin wrappers around it, so it can be wrapped as a VS Code extension, a Cursor/Windsurf extension, or an npm library for any Node app

## Steps
- [x] 1. Scaffold npm workspace (core, web, vscode-ext) with TypeScript, vitest and a root package.json; run `npm test` to confirm the harness passes
- [x] 2. Define the trace schema (prompt, model, params, tools, output, tokens, cost, latency, failure reason, tags, timestamps) in core with zod validation and unit tests
- [x] 3. Implement the local trace store (SQLite via better-sqlite3) with insert/query/list/filter by tag, model, failure and date; add tests
- [x] 4. Implement the capture wrapper `trace(fn, opts)` that wraps any LLM call, records tokens/cost/latency/failure reason, and persists the trace; add tests with a mock model
- [x] 5. Implement the cost ledger: per-model pricing table, cost calculation, budget check and spend-by-tag/project aggregation; add tests
- [x] 6. Implement replay: re-run a stored trace with the same model/params, diff output/cost/latency, and record replay results; add tests
- [x] 7. Build the CLI (`prompttrace capture|list|show|replay|export`) with tests and a sample trace fixture
- [x] 8. Build the local web UI (trace list, detail with prompt/output diff, cost chart, failure breakdown) reading from the same store; verify with a smoke test
- [x] 9. Build the VS Code extension: trace panel, replay command, status-bar cost badge, all calling @prompttrace/core; verify it activates in a dev host
- [x] 10. Add JSONL export/import and a CI gate command (`prompttrace gate --max-cost`) with tests
- [x] 11. Write the README: what it is, how to run the CLI/web/extension locally, how to use the core package as a plugin/library, and how to wrap it as a VS Code extension or npm library
- [x] 12. Fix CLI bin wrapper to propagate main()'s exit code (gate=1 on fail, 2 on usage error, 1 on missing trace)
- [x] 13. Make `prompttrace import` idempotent by deduplicating on trace id
- [x] 14. Make `replay` accept a real replayed output/tokens/cost (or clearly mark it as a stub) so outputMatch and deltas are meaningful
- [ ] 15. Add a `configuration` section to the extension's package.json and read `prompttrace.dbPath` via `vscode.workspace.getConfiguration`; also note/avoid the 5173 port collision between prod server and Vite dev server
