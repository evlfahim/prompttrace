import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, parseArgs } from '../src/cli.js';

function makeIO() {
  const out: string[] = []; const err: string[] = [];
  return {
    io: { stdout: (s: string) => out.push(s), stderr: (s: string) => err.push(s), stdin: async () => '' },
    out: () => out.join('\n'), err: () => err.join('\n'),
  };
}

let dir: string; let db: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pt-cli-')); db = join(dir, 'test.db'); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('parseArgs', () => {
  it('parses positional and flags', () => {
    const p = parseArgs(['list', '--tag', 'x', '--json', '--limit=5']);
    expect(p._).toEqual(['list']);
    expect(p.flags.tag).toBe('x');
    expect(p.flags.json).toBe(true);
    expect(p.flags.limit).toBe('5');
  });
});

describe('capture', () => {
  it('captures a trace with flags', async () => {
    const { io, out } = makeIO();
    const code = await main(['capture', '--db', db, '--model', 'gpt-4o-mini', '--prompt', 'hi', '--output', 'hello', '--tokens', '10,5', '--tags', 'a,b'], io);
    expect(code).toBe(0);
    expect(out()).toMatch(/captured trace/);
  });
  it('requires --model', async () => {
    const { io, err } = makeIO();
    const code = await main(['capture', '--db', db, '--prompt', 'hi'], io);
    expect(code).toBe(2);
    expect(err()).toMatch(/--model/);
  });
});

describe('list/show/export/import', () => {
  it('round-trips a trace', async () => {
    const cap = makeIO();
    await main(['capture', '--db', db, '--model', 'gpt-4o-mini', '--prompt', 'hi', '--output', 'yo', '--tags', 'demo'], cap.io);
    const list = makeIO();
    await main(['list', '--db', db], list.io);
    expect(list.out()).toMatch(/demo/);
    const show = makeIO();
    const listJson = makeIO();
    await main(['list', '--db', db, '--json'], listJson.io);
    const id = JSON.parse(listJson.out())[0].id;
    const code = await main(['show', '--db', db, id], show.io);
    expect(code).toBe(0);
    expect(show.out()).toMatch(/hi/);
    const exp = makeIO();
    const outFile = join(dir, 'out.jsonl');
    await main(['export', '--db', db, '--out', outFile], exp.io);
    expect(existsSync(outFile)).toBe(true);
    expect(readFileSync(outFile, 'utf8').trim().split('\n')).toHaveLength(1);
  });
  it('imports a JSONL fixture', async () => {
    const imp = makeIO();
    const fixture = join(__dirname, '..', 'fixtures', 'sample-traces.jsonl');
    const code = await main(['import', '--db', db, fixture], imp.io);
    expect(code).toBe(0);
    expect(imp.out()).toMatch(/imported 4/);
    const list = makeIO();
    await main(['list', '--db', db], list.io);
    expect(list.out()).toMatch(/4 trace/);
  });
  it('import is idempotent (dedupes on trace id)', async () => {
    const fixture = join(__dirname, '..', 'fixtures', 'sample-traces.jsonl');
    const first = makeIO();
    await main(['import', '--db', db, fixture], first.io);
    expect(first.out()).toMatch(/imported 4/);
    const second = makeIO();
    await main(['import', '--db', db, fixture], second.io);
    expect(second.out()).toMatch(/imported 0/);
    expect(second.out()).toMatch(/4 duplicate/);
    const list = makeIO();
    await main(['list', '--db', db], list.io);
    expect(list.out()).toMatch(/4 trace/);
  });
});

describe('replay', () => {
  it('replays a stored trace', async () => {
    const cap = makeIO();
    await main(['capture', '--db', db, '--model', 'gpt-4o-mini', '--prompt', 'hi', '--output', 'yo'], cap.io);
    const listJson = makeIO();
    await main(['list', '--db', db, '--json'], listJson.io);
    const id = JSON.parse(listJson.out())[0].id;
    const rep = makeIO();
    const code = await main(['replay', '--db', db, id, '--output', 'yo'], rep.io);
    expect(code).toBe(0);
    expect(rep.out()).toMatch(/output match:\s+true/);
  });
});

describe('gate', () => {
  it('passes when under budget and fails when over', async () => {
    const cap = makeIO();
    await main(['capture', '--db', db, '--model', 'gpt-4o', '--prompt', 'hi', '--output', 'yo', '--tokens', '1000000,1000000'], cap.io);
    const pass = makeIO();
    const code = await main(['gate', '--db', db, '--max-cost', '100'], pass.io);
    expect(code).toBe(0);
    expect(pass.out()).toMatch(/GATE: PASS/);
    const fail = makeIO();
    const code2 = await main(['gate', '--db', db, '--max-cost', '0.01'], fail.io);
    expect(code2).toBe(1);
    expect(fail.out()).toMatch(/GATE: FAIL/);
  });
  it('requires --max-cost', async () => {
    const { io, err } = makeIO();
    const code = await main(['gate', '--db', db], io);
    expect(code).toBe(2);
    expect(err()).toMatch(/--max-cost/);
  });
  it('supports json output', async () => {
    const cap = makeIO();
    await main(['capture', '--db', db, '--model', 'gpt-4o-mini', '--prompt', 'hi', '--output', 'yo', '--tokens', '1000,1000'], cap.io);
    const g = makeIO();
    await main(['gate', '--db', db, '--max-cost', '10', '--json'], g.io);
    const parsed = JSON.parse(g.out());
    expect(parsed.exceeded).toBe(false);
    expect(parsed.budget).toBe(10);
  });
});

describe('replay with real replayed values', () => {
  it('accepts --output/--tokens/--cost/--latency and reports deltas', async () => {
    const cap = makeIO();
    await main(['capture', '--db', db, '--model', 'gpt-4o', '--prompt', 'hi', '--output', 'a', '--tokens', '10,5'], cap.io);
    const listJson = makeIO();
    await main(['list', '--db', db, '--json'], listJson.io);
    const id = JSON.parse(listJson.out())[0].id;
    const rep = makeIO();
    const code = await main(['replay', '--db', db, id, '--output', 'b', '--tokens', '12,7', '--cost', '0.002', '--latency', '150'], rep.io);
    expect(code).toBe(0);
    expect(rep.out()).toMatch(/output match:\s+false/);
    expect(rep.out()).not.toMatch(/stub:/);
  });

  it('marks stub replay when no real values provided', async () => {
    const cap = makeIO();
    await main(['capture', '--db', db, '--model', 'gpt-4o', '--prompt', 'hi', '--output', 'a'], cap.io);
    const listJson = makeIO();
    await main(['list', '--db', db, '--json'], listJson.io);
    const id = JSON.parse(listJson.out())[0].id;
    const rep = makeIO();
    await main(['replay', '--db', db, id], rep.io);
    expect(rep.out()).toMatch(/stub:/);
  });
});
