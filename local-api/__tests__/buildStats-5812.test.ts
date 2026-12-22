import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { codexEntries, mergeLedger, readBuildStats } from '../build-stats';
import { chatFamily, claudeChatName, joinedMinutes, launcherChats, mergeWork, tokenTotal, workDays, type TokenDay } from '../../shared/buildStats';
import { compactCountText } from '../../shared/numberText';

// CIV-5812 (Ryan, 2026-12-14: "how many tokens we have used to build Atlas"; "ideally it auto updates too"): token counts
// from the chats' logs, saved to a lasting file so days whose logs the tools delete keep their totals.
const claudeLine = (id: string, at: string, u: Record<string, number>, text = 'secret text') =>
  JSON.stringify({ timestamp: at, requestId: `req_${id}`, message: { id, content: [{ type: 'text', text }], usage: u } });
// CIV-5968: a user line; only origin kind "human" is one of Ryan's own messages.
const userLine = (uuid: string, at: string, kind: string | null, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: 'user', uuid, timestamp: at, ...(kind ? { origin: { kind } } : {}), message: { role: 'user', content: 'secret text' }, ...extra });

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
    // CIV-5968: two of Ryan's messages 8 minutes apart (one stretch: 8 minutes), a peer chat's message, a helper's prompt and a
    // tool result (none his); the chat's answers 23:30 and 23:40 (one busy stretch: 10 minutes).
    writeFileSync(join(proj, 's1.jsonl'), [
      userLine('u1', '2026-12-10T23:20:00Z', 'human'), userLine('u2', '2026-12-10T23:28:00Z', 'human'),
      userLine('p1', '2026-12-10T23:29:00Z', 'peer'), userLine('h1', '2026-12-10T23:29:30Z', 'human', { isSidechain: true }), userLine('t1', '2026-12-10T23:29:40Z', null),
      claudeLine('msg_a', '2026-12-10T23:30:00Z', u), claudeLine('msg_a', '2026-12-10T23:30:01Z', u), claudeLine('msg_c', '2026-12-10T23:40:00Z', u), '{"type":"user"}',
    ].join('\n'));
    writeFileSync(join(proj, 's1/subagents/agent-x.jsonl'), claudeLine('msg_b', '2026-12-11T15:00:00Z', u));
    // A resumed session repeats msg_a and Ryan's u2.
    writeFileSync(join(proj, 's2.jsonl'), [claudeLine('msg_a', '2026-12-10T23:30:00Z', u), userLine('u2', '2026-12-10T23:28:00Z', 'human')].join('\n'));
    mkdirSync(join(home, '.claude/projects/-Users-atlas-Developer-Code-Products-Transit-Stats'), { recursive: true });
    writeFileSync(join(home, '.claude/projects/-Users-atlas-Developer-Code-Products-Transit-Stats/t.jsonl'), claudeLine('msg_t', '2026-12-10T12:00:00Z', u));
    const gem = join(home, '.gemini/antigravity-cli/brain/b1/.system_generated/logs');
    mkdirSync(gem, { recursive: true });
    writeFileSync(join(gem, 'transcript_full.jsonl'), JSON.stringify({ created_at: '2026-12-13T18:28:54Z', input_tokens: 10, cache_read_tokens: 5, output_tokens: 3 }));
    const ledger = join(home, 'ledger.json');

    const first = await readBuildStats(home, ledger, () => ['2026-12-10', '2026-12-10', '2026-11-01']);
    const row = (tool: string, day: string) => first.days.find(d => d.tool === tool && d.day === day);
    expect(row('Claude', '2026-12-10')).toMatchObject({ chat: 'data', tokens: { input: 4, cacheRead: 200, cacheWrite: 100, output: 16 } });
    expect(row('Claude', '2026-12-11')?.tokens.output).toBe(8);
    // The Gemini transcript names no Atlas MCP call and holds no folder, so its tokens are left out as unplaced, as is the
    // other project's Claude answer.
    expect(row('Gemini', '2026-12-13')).toBeUndefined();
    expect(first.unplaced).toEqual([
      { tool: 'Claude', tokens: { input: 2, cacheRead: 100, cacheWrite: 50, output: 8 } },
      { tool: 'Gemini', tokens: { input: 10, cacheRead: 5, cacheWrite: 0, output: 3 } },
    ]);
    expect(first.days.filter(d => d.tool === 'Claude')).toHaveLength(2);
    // Counts only: no log text reaches the saved file or the answer.
    expect(readFileSync(ledger, 'utf8')).not.toContain('secret');
    expect(JSON.stringify(first)).not.toContain('secret');

    // The tools delete old logs: the saved Dec 10 total stays.
    rmSync(join(proj, 's1.jsonl'));
    rmSync(join(proj, 's2.jsonl'));
    const later = await readBuildStats(home, ledger, () => []);
    expect(later.days.find(d => d.tool === 'Claude' && d.day === '2026-12-10')?.tokens.output).toBe(16);
    // Its work counts stay too.
    expect(later.work?.find(w => w.day === '2026-12-10')).toMatchObject({ yourMinutes: 8, aiMinutes: 10, messages: 2 });
    // Dec 10: Ryan's 8-minute stretch and 2 messages, the chat's 10 busy minutes; a lone answer on Dec 11 adds none.
    expect(first.work).toEqual([
      { day: '2026-12-11', yourMinutes: 0, aiMinutes: 0, messages: 0, commits: 0 },
      { day: '2026-12-10', yourMinutes: 8, aiMinutes: 10, messages: 2, commits: 2 },
      { day: '2026-11-01', yourMinutes: null, aiMinutes: null, messages: null, commits: 1 },
    ]);
  });

  // CIV-5968 (Ryan: "You could put my all time messages as a marker? idk. and then sure to both too? idk").
  it('joins times under the gap into stretches, on the Toronto day each starts, and leaves days before the oldest log unknown', () => {
    const t = (iso: string) => Date.parse(iso);
    // 03:00-03:14 UTC Dec 11 is Dec 10 in Toronto: one 14-minute stretch; a 15-minute gap starts a new one (a lone time adds none).
    expect(joinedMinutes([t('2026-12-11T03:14:00Z'), t('2026-12-11T03:00:00Z'), t('2026-12-11T03:07:00Z'), t('2026-12-11T03:29:00Z')]))
      .toEqual(new Map([['2026-12-10', 14]]));
    expect(workDays([{ day: '2026-12-10', yourMinutes: 14, aiMinutes: 30, messages: 4 }], ['2026-12-09'])).toEqual([
      { day: '2026-12-10', yourMinutes: 14, aiMinutes: 30, messages: 4, commits: 0 },
      { day: '2026-12-09', yourMinutes: null, aiMinutes: null, messages: null, commits: 1 },
    ]);
    // A saved day keeps each figure's larger read (logs only shrink).
    expect(mergeWork([{ day: '2026-12-10', yourMinutes: 14, aiMinutes: 5, messages: 4 }], [{ day: '2026-12-10', yourMinutes: 3, aiMinutes: 30, messages: 1 }]))
      .toEqual([{ day: '2026-12-10', yourMinutes: 14, aiMinutes: 30, messages: 4 }]);
  });

  // CIV-5969 (Ryan picked 1: one row per chat family, data = data + data2 + data3): families come from the launcher's list.
  it('reads chat families from the launcher list', () => {
    const chats = launcherChats('  local ATLAS_CHATS="manager | data | data2 | data3 | live | live2 | api1 | api2 | ux"\n');
    expect(chats).toEqual(['manager', 'data', 'data2', 'data3', 'live', 'live2', 'api1', 'api2', 'ux']);
    expect(['data', 'data2', 'data3', 'live2', 'api1', 'ux'].map(c => chatFamily(c, chats))).toEqual(['data', 'data', 'data', 'live', 'api', 'ux']);
    // A chat the launcher doesn't list (a folder name with a number) keeps its own name.
    expect(chatFamily('main checkout', chats)).toBe('main checkout');
    expect(chatFamily('c5061', chats)).toBe('c5061');
    expect(launcherChats('no list here')).toEqual([]);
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
    // CIV-5812 critic: the unit follows the rounded figure, never "1000 million".
    expect(compactCountText(1e9 - 3e5)).toBe('1.0 billion');
    expect(compactCountText(1e9 - 300)).toBe('1.0 billion');
    expect(compactCountText(99_960_000)).toBe('100 million');
  });
});
