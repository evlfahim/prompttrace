# Changelog

## 0.1.0

Initial release.

- Local-first trace store (SQLite via better-sqlite3) with insert/query/list/filter by tag, model, failure, project, prompt version and date.
- Structured trace record: prompt, model, params, tools, output, tokens, cost, latency, failure reason, tags, project, prompt version, timestamps — validated with zod.
- `trace(fn, opts)` capture wrapper: wraps any LLM call and records tokens/cost/latency/failure reason; `classifyError` maps errors to failure reasons.
- Cost ledger: per-model pricing table, cost calculation, budget check, spend-by-tag/project/model aggregation.
- Replay engine: re-run a stored trace against the same model/params, diff output/cost/latency/tokens, record replay results.
- CLI (`prompttrace`): `capture`, `list`, `show`, `replay`, `export`, `import`, `gate` (CI gate with `--max-cost`).
- Local web UI: trace list with filters, detail view with prompt/output diff, cost-by-model chart, failure-reason breakdown.
- VS Code extension: trace tree view, replay command, status-bar cost badge, `prompttrace.dbPath` configuration.
- JSONL export/import (idempotent on trace id) and CI gate command.
- Prompt versioning: tag prompts and compare versions across traces.
