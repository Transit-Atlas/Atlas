import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { codexEntries, mergeLedger, readBuildStats } from '../build-stats';
import { buildStatsHour, claudeChatName, tokenTotal, workDays, type TokenDay } from '../../shared/buildStats';
import { compactCountText } from '../../shared/numberText';

// CIV-5812 (Ryan, 2026-12-14: "how many tokens we have used to build Atlas"; "ideally it auto updates too"): token counts
// from the chats' logs, saved to a lasting file so days whose logs the tools delete keep their totals.
const claudeLine = (id: string, at: string, u: Record<string, number>, text = 'secret text') =>
  JSON.stringify({ timestamp: at, requestId: `req_${id}`, message: { id, content: [{ type: 'text', text }], usage: u } });

let home = '';
afterEach(() => { if (home) rmSync(home, { recursive: true, force: true }); home = ''; });

describe('build stats (CIV-5812)', () => {
  it('names Atlas chats from their folders and leaves other projects out', () => {
    expect(claudeChatName('-Users-atlas-Developer-Code-Platforms-Atlas-worktrees-data3')).toBe('data3');
    expect(claudeChatName('-Users-atlas-Developer-Agents-roles-atlas-manager')).toBe('manager');
    expect(claudeChatName('-Users-atlas-Developer-Code-Platforms-Atlas')).toBe('main checkout');
    expect(claudeChatName('-Users-atlas-Developer-Code-Platforms-Atlas-editorial')).toBe('editorial');
    expect(claudeChatName('-Users-atlas-Developer-Code-Products-Transit-Stats')).toBeNull();
    expect(claudeChatName('-Users-atlas-Developer-Agents-roles-transitstats-strategy')).toBeNull();
  });

  it('counts Codex by the change in each running total', () => {
    const tc = (at: string, input: number, cached: number, output: number) =>
      JSON.stringify({ timestamp: at, payload: { info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } } });
    const e = codexEntries([tc('2026-12-06T18:00:00Z', 100, 60, 10), tc('2026-12-06T18:01:00Z', 100, 60, 10), tc('2026-12-07T18:00:00Z', 300, 200, 15)]);
    expect(e.map(x => [x.day, x.tokens])).toEqual([
      ['2026-12-06', { input: 40, cacheRead: 60, cacheWrite: 0, output: 10 }],
      ['2026-12-07', { input: 60, cacheRead: 140, cacheWrite: 0, output: 5 }],
    ]);
  });

  it('reads every tool, counts a repeated Claude answer once, saves the days and keeps them after the logs go', async () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-'));
    const proj = join(home, '.claude/projects/-Users-atlas-Developer-Code-Platforms-Atlas-worktrees-data');
    mkdirSync(join(proj, 's1/subagents'), { recursive: true });
    const u = { input_tokens: 2, cache_read_input_tokens: 100, cache_creation_input_tokens: 50, output_tokens: 8 };
    // 23:30 UTC on Dec 10 is Dec 10 in Toronto; the same answer written twice (two content blocks) counts once.
    writeFileSync(join(proj, 's1.jsonl'), [claudeLine('msg_a', '2026-12-10T23:30:00Z', u), claudeLine('msg_a', '2026-12-10T23:30:01Z', u), '{"type":"user"}'].join('\n'));
    writeFileSync(join(proj, 's1/subagents/agent-x.jsonl'), claudeLine('msg_b', '2026-12-11T15:00:00Z', u));
    // A resumed session repeats msg_a.
    writeFileSync(join(proj, 's2.jsonl'), claudeLine('msg_a', '2026-12-10T23:30:00Z', u));
    mkdirSync(join(home, '.claude/projects/-Users-atlas-Developer-Code-Products-Transit-Stats'), { recursive: true });
    writeFileSync(join(home, '.claude/projects/-Users-atlas-Developer-Code-Products-Transit-Stats/t.jsonl'), claudeLine('msg_t', '2026-12-10T12:00:00Z', u));
    const gem = join(home, '.gemini/antigravity-cli/brain/b1/.system_generated/logs');
    mkdirSync(gem, { recursive: true });
    writeFileSync(join(gem, 'transcript_full.jsonl'), JSON.stringify({ created_at: '2026-12-13T18:28:54Z', input_tokens: 10, cache_read_tokens: 5, output_tokens: 3 }));
    const ledger = join(home, 'ledger.json');

    const first = await readBuildStats(home, ledger, () => ['2026-12-10', '2026-12-10', '2026-11-01']);
    const row = (tool: string, day: string) => first.days.find(d => d.tool === tool && d.day === day);
    expect(row('Claude', '2026-12-10')).toMatchObject({ chat: 'data', tokens: { input: 2, cacheRead: 100, cacheWrite: 50, output: 8 } });
    expect(row('Claude', '2026-12-11')?.tokens.output).toBe(8);
    expect(row('Gemini', '2026-12-13')?.tokens).toEqual({ input: 10, cacheRead: 5, cacheWrite: 0, output: 3 });
    expect(first.days.filter(d => d.tool === 'Claude')).toHaveLength(2);
    // Counts only: no log text reaches the saved file or the answer.
    expect(readFileSync(ledger, 'utf8')).not.toContain('secret');
    expect(JSON.stringify(first)).not.toContain('secret');

    // The tools delete old logs: the saved Dec 10 total stays.
    rmSync(join(proj, 's1.jsonl'));
    rmSync(join(proj, 's2.jsonl'));
    const later = await readBuildStats(home, ledger, () => []);
    expect(later.days.find(d => d.tool === 'Claude' && d.day === '2026-12-10')?.tokens.output).toBe(8);
    // Its active hour stays counted too.
    expect(later.work?.find(w => w.day === '2026-12-10')?.activeHours).toBe(1);
    // Hours: Dec 10 18:xx, Dec 11 10:xx and Dec 13 13:xx Toronto; commits from git.
    expect(first.work).toEqual([
      { day: '2026-12-13', activeHours: 1, commits: 0 },
      { day: '2026-12-11', activeHours: 1, commits: 0 },
      { day: '2026-12-10', activeHours: 1, commits: 2 },
      { day: '2026-11-01', activeHours: null, commits: 1 },
    ]);
  });

  it('counts each clock hour once, in Toronto time, and leaves hours before the oldest log unknown', () => {
    expect(buildStatsHour('2026-12-11T03:30:00Z')).toBe('2026-12-10T22');
    expect(workDays(['2026-12-10T22', '2026-12-10T22', '2026-12-10T23'], ['2026-12-09'])).toEqual([
      { day: '2026-12-10', activeHours: 2, commits: 0 },
      { day: '2026-12-09', activeHours: null, commits: 1 },
    ]);
  });

  it('never lowers a saved day', () => {
    const d = (output: number): TokenDay => ({ tool: 'Claude', chat: 'data', day: '2026-12-10', tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output } });
    expect(tokenTotal(mergeLedger([d(10)], [d(4)])[0].tokens)).toBe(10);
    expect(tokenTotal(mergeLedger([d(10)], [d(12)])[0].tokens)).toBe(12);
  });

  it('writes big counts for a tile', () => {
    expect(compactCountText(1_234_567_890)).toBe('1.2 billion');
    expect(compactCountText(345_600_000)).toBe('346 million');
    expect(compactCountText(12_345)).toBe('12,345');
  });
});
