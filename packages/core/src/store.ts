import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { NewTrace, Trace, NewTraceSchema, TraceSchema } from './schema.js';

export interface TraceFilter {
  tag?: string;
  model?: string;
  failure?: string | null; // failure reason; null means "no failure"
  project?: string;
  promptVersion?: string;
  from?: string; // ISO date/datetime
  to?: string;
  limit?: number;
  offset?: number;
  order?: 'asc' | 'desc';
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS traces (
  id TEXT PRIMARY KEY,
  prompt TEXT NOT NULL,
  model TEXT NOT NULL,
  params TEXT NOT NULL DEFAULT '{}',
  tools TEXT NOT NULL DEFAULT '[]',
  output TEXT,
  tokens TEXT,
  cost REAL,
  latencyMs REAL,
  failureReason TEXT,
  failureDetail TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  project TEXT,
  promptVersion TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traces_model ON traces(model);
CREATE INDEX IF NOT EXISTS idx_traces_failure ON traces(failureReason);
CREATE INDEX IF NOT EXISTS idx_traces_createdAt ON traces(createdAt);
CREATE INDEX IF NOT EXISTS idx_traces_project ON traces(project);
CREATE TABLE IF NOT EXISTS replays (
  id TEXT PRIMARY KEY,
  originalId TEXT NOT NULL,
  replayedAt TEXT NOT NULL,
  outputMatch INTEGER NOT NULL,
  outputDiff TEXT NOT NULL DEFAULT '',
  cost REAL,
  costDelta REAL,
  latencyMs REAL,
  latencyDelta REAL,
  tokens TEXT,
  tokensDelta INTEGER,
  failureReason TEXT,
  traceId TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_replays_original ON replays(originalId);
`;

function rowToTrace(row: any): Trace {
  return TraceSchema.parse({
    id: row.id,
    prompt: row.prompt,
    model: row.model,
    params: JSON.parse(row.params),
    tools: JSON.parse(row.tools),
    output: row.output,
    tokens: row.tokens ? JSON.parse(row.tokens) : null,
    cost: row.cost,
    latencyMs: row.latencyMs,
    failureReason: row.failureReason,
    failureDetail: row.failureDetail,
    tags: JSON.parse(row.tags),
    project: row.project,
    promptVersion: row.promptVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export class TraceStore {
  private db: Database.Database;

  constructor(path = ':memory:') {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA_SQL);
  }

  close(): void {
    this.db.close();
  }

  insert(input: NewTrace): Trace {
    const parsed = NewTraceSchema.parse(input);
    const now = new Date().toISOString();
    const trace: Trace = TraceSchema.parse({
      ...parsed,
      id: parsed.id ?? randomUUID(),
      createdAt: parsed.createdAt ?? now,
      updatedAt: parsed.updatedAt ?? now,
    });
    this.db.prepare(`
      INSERT INTO traces (id, prompt, model, params, tools, output, tokens, cost, latencyMs,
        failureReason, failureDetail, tags, project, promptVersion, createdAt, updatedAt)
      VALUES (@id, @prompt, @model, @params, @tools, @output, @tokens, @cost, @latencyMs,
        @failureReason, @failureDetail, @tags, @project, @promptVersion, @createdAt, @updatedAt)
    `).run({
      id: trace.id,
      prompt: trace.prompt,
      model: trace.model,
      params: JSON.stringify(trace.params),
      tools: JSON.stringify(trace.tools),
      output: trace.output,
      tokens: trace.tokens ? JSON.stringify(trace.tokens) : null,
      cost: trace.cost,
      latencyMs: trace.latencyMs,
      failureReason: trace.failureReason,
      failureDetail: trace.failureDetail,
      tags: JSON.stringify(trace.tags),
      project: trace.project,
      promptVersion: trace.promptVersion,
      createdAt: trace.createdAt,
      updatedAt: trace.updatedAt,
    });
    return trace;
  }

  get(id: string): Trace | null {
    const row = this.db.prepare('SELECT * FROM traces WHERE id = ?').get(id);
    return row ? rowToTrace(row) : null;
  }

  update(id: string, patch: Partial<NewTrace>): Trace | null {
    const existing = this.get(id);
    if (!existing) return null;
    const merged = TraceSchema.parse({ ...existing, ...patch, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() });
    this.db.prepare(`
      UPDATE traces SET prompt=@prompt, model=@model, params=@params, tools=@tools, output=@output,
        tokens=@tokens, cost=@cost, latencyMs=@latencyMs, failureReason=@failureReason,
        failureDetail=@failureDetail, tags=@tags, project=@project, promptVersion=@promptVersion,
        updatedAt=@updatedAt
      WHERE id=@id
    `).run({
      id: merged.id,
      prompt: merged.prompt,
      model: merged.model,
      params: JSON.stringify(merged.params),
      tools: JSON.stringify(merged.tools),
      output: merged.output,
      tokens: merged.tokens ? JSON.stringify(merged.tokens) : null,
      cost: merged.cost,
      latencyMs: merged.latencyMs,
      failureReason: merged.failureReason,
      failureDetail: merged.failureDetail,
      tags: JSON.stringify(merged.tags),
      project: merged.project,
      promptVersion: merged.promptVersion,
      updatedAt: merged.updatedAt,
    });
    return merged;
  }

  delete(id: string): boolean {
    const res = this.db.prepare('DELETE FROM traces WHERE id = ?').run(id);
    return res.changes > 0;
  }

  list(filter: TraceFilter = {}): Trace[] {
    const where: string[] = [];
    const params: Record<string, unknown> = {};
    if (filter.model) { where.push('model = @model'); params.model = filter.model; }
    if (filter.project) { where.push('project = @project'); params.project = filter.project; }
    if (filter.promptVersion) { where.push('promptVersion = @promptVersion'); params.promptVersion = filter.promptVersion; }
    if (filter.failure !== undefined) {
      if (filter.failure === null) where.push('failureReason IS NULL');
      else { where.push('failureReason = @failure'); params.failure = filter.failure; }
    }
    if (filter.tag) { where.push("EXISTS (SELECT 1 FROM json_each(traces.tags) WHERE json_each.value = @tag)"); params.tag = filter.tag; }
    if (filter.from) { where.push('createdAt >= @from'); params.from = filter.from; }
    if (filter.to) { where.push('createdAt <= @to'); params.to = filter.to; }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order = filter.order === 'asc' ? 'ASC' : 'DESC';
    let sql = `SELECT * FROM traces ${whereSql} ORDER BY createdAt ${order}`;
    if (filter.limit !== undefined) { sql += ' LIMIT @limit'; params.limit = filter.limit; }
    if (filter.offset !== undefined) { sql += ' OFFSET @offset'; params.offset = filter.offset; }
    const rows = this.db.prepare(sql).all(params) as any[];
    return rows.map(rowToTrace);
  }

  count(filter: TraceFilter = {}): number {
    return this.list({ ...filter, limit: undefined, offset: undefined }).length;
  }

  distinctModels(): string[] {
    const rows = this.db.prepare('SELECT DISTINCT model FROM traces ORDER BY model').all() as any[];
    return rows.map(r => r.model);
  }

  distinctTags(): string[] {
    const rows = this.db.prepare(`
      SELECT DISTINCT value AS tag FROM traces, json_each(traces.tags) ORDER BY tag
    `).all() as any[];
    return rows.map(r => r.tag);
  }

  insertReplay(r: { id: string; originalId: string; replayedAt: string; outputMatch: boolean; outputDiff: string; cost: number | null; costDelta: number | null; latencyMs: number | null; latencyDelta: number | null; tokens: { prompt: number; completion: number; total: number } | null; tokensDelta: number | null; failureReason: string | null; trace: { id: string } }): void {
    this.db.prepare(`
      INSERT INTO replays (id, originalId, replayedAt, outputMatch, outputDiff, cost, costDelta, latencyMs, latencyDelta, tokens, tokensDelta, failureReason, traceId)
      VALUES (@id, @originalId, @replayedAt, @outputMatch, @outputDiff, @cost, @costDelta, @latencyMs, @latencyDelta, @tokens, @tokensDelta, @failureReason, @traceId)
    `).run({
      id: r.id,
      originalId: r.originalId,
      replayedAt: r.replayedAt,
      outputMatch: r.outputMatch ? 1 : 0,
      outputDiff: r.outputDiff,
      cost: r.cost,
      costDelta: r.costDelta,
      latencyMs: r.latencyMs,
      latencyDelta: r.latencyDelta,
      tokens: r.tokens ? JSON.stringify(r.tokens) : null,
      tokensDelta: r.tokensDelta,
      failureReason: r.failureReason,
      traceId: r.trace.id,
    });
  }

  listReplays(originalId?: string): any[] {
    if (originalId) {
      return this.db.prepare('SELECT * FROM replays WHERE originalId = ? ORDER BY replayedAt DESC').all(originalId) as any[];
    }
    return this.db.prepare('SELECT * FROM replays ORDER BY replayedAt DESC').all() as any[];
  }
}
