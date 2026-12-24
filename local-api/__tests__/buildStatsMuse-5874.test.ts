// CIV-5874 (Ryan, 2026-12-15: "For the token tracking I wonder if it can support Muse too"): Build stats counts Muse's
// model calls from its session logs, each once, the way it counts the other tools.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { museEntry, readBuildStats } from '../build-stats';
import { BUILD_STATS_TOOLS } from '../../shared/buildStats';

const at = (iso: string) => Date.parse(iso) * 1000;
const step = (id: string, iso: string, u: Record<string, number>) => JSON.stringify({ id, recorded_at: at(iso), payload: { event: { kind: 'model_completed', model: 'muse-ember-1.1', usage: u } } });
const review = (id: string, iso: string, u: Record<string, number>) => JSON.stringify({ id, recorded_at: at(iso), payload: { event: { kind: 'automated_review_completed', usage: u } } });
const attribution = (id: string, iso: string) => JSON.stringify({ id, recorded_at: at(iso), payload: { event: { kind: 'goal_usage_attribution', record: { quantity: { input_tokens: 999 } }, usage: { input_tokens: 999 } } } });

let home = '';
afterEach(() => { if (home) rmSync(home, { recursive: true, force: true }); home = ''; });

describe('Build stats counts Muse (CIV-5874)', () => {
  it('Muse is one of the tools', () => expect(BUILD_STATS_TOOLS).toContain('Muse'));

  it('a model step: its input holds the cached part, so new input is the rest', () => {
    expect(museEntry(step('r1', '2026-12-15T02:30:00Z', { input_tokens: 1000, cache_read_tokens: 900, cache_write_tokens: 0, output_tokens: 40, reasoning_tokens: 10 }))?.tokens)
      .toEqual({ input: 100, cacheRead: 900, cacheWrite: 0, output: 40 });
  });

  it('the approval reviewer\'s call counts too, by its own fields', () => {
    expect(museEntry(review('r2', '2026-12-15T02:30:00Z', { input_tokens: 500, cached_input_tokens: 300, non_cached_input_tokens: 200, output_tokens: 7 }))?.tokens)
      .toEqual({ input: 200, cacheRead: 300, cacheWrite: 0, output: 7 });
  });

  it('a line that only repeats a step\'s count (goal_usage_attribution) is not counted', () => {
    expect(museEntry(attribution('r3', '2026-12-15T02:30:00Z'))).toBeNull();
  });

  it('reads sessions and subagents, counts a record a second log repeats once, and leaves view snapshots out', async () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-muse-'));
    const s = join(home, '.local/share/muse/sessions');
    mkdirSync(join(s, '2026/12/14/sess-a/subagent/sub-b'), { recursive: true });
    mkdirSync(join(s, '2026/12/14/sub-b'), { recursive: true });
    mkdirSync(join(s, '.msp-view-g15/sess-a'), { recursive: true });
    const u = { input_tokens: 1000, cache_read_tokens: 900, cache_write_tokens: 0, output_tokens: 40 };
    writeFileSync(join(s, '2026/12/14/sess-a/session.jsonl'), [step('a1', '2026-12-15T02:30:00Z', u), attribution('a2', '2026-12-15T02:30:00Z'), '{"record_type":"event"}'].join('\n'));
    // The subagent's log, and the same subagent's own session folder repeating its records.
    writeFileSync(join(s, '2026/12/14/sess-a/subagent/sub-b/session.jsonl'), step('b1', '2026-12-15T03:10:00Z', u));
    writeFileSync(join(s, '2026/12/14/sub-b/session.jsonl'), [step('b1', '2026-12-15T03:10:00Z', u), review('b2', '2026-12-15T03:11:00Z', { input_tokens: 50, cached_input_tokens: 0, output_tokens: 5 })].join('\n'));
    writeFileSync(join(s, '.msp-view-g15/sess-a/snapshot-x.jsonl'), step('v1', '2026-12-15T03:00:00Z', u));
    // The session index places sess-a in an Atlas worktree; sub-b's own folder sits outside Atlas, so its extra
    // reviewer call is left out as unplaced instead of counted.
    const indexDir = join(home, '.local/share/muse');
    mkdirSync(indexDir, { recursive: true });
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
    const index = new DatabaseSync(join(indexDir, 'session-index.db'));
    index.exec('CREATE TABLE sessions (session_log_path TEXT, workspace_root TEXT)');
    const put = index.prepare('INSERT INTO sessions VALUES (?, ?)');
    put.run(join(s, '2026/12/14/sess-a/session.jsonl'), '/Users/atlas/Developer/Code/Platforms/Atlas-worktrees/data');
    put.run(join(s, '2026/12/14/sub-b/session.jsonl'), '/Users/atlas');
    index.close();
    const out = await readBuildStats(home, join(home, 'ledger.json'), () => []);
    const muse = out.days.filter(d => d.tool === 'Muse');
    // Toronto day: 02:30 and 03:10 UTC on Dec 15 are the evening of Dec 14. The subagent nested under sess-a takes
    // sess-a's placed folder; sub-b's own extra call is unplaced.
    expect(muse).toEqual([{ tool: 'Muse', day: '2026-12-14', tokens: { input: 200, cacheRead: 1800, cacheWrite: 0, output: 80 } }]);
    expect(out.unplaced).toEqual([{ tool: 'Muse', tokens: { input: 50, cacheRead: 0, cacheWrite: 0, output: 5 } }]);
  });
});
