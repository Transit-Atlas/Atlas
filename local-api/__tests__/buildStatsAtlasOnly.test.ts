// A session counts only when it worked on Atlas: it ran in an Atlas folder or used the Atlas MCP server. Each tool's
// fixture here carries only that evidence (a folder, a server name), the way the real logs do.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { claudeUsesAtlasMcp, codexPlace, geminiUsesAtlasMcp, mergeLedger, museUsesAtlasMcp, readBuildStats } from '../build-stats';
import { atlasSessionCounts, claudeFolderPath, isAtlasMcpName, isAtlasPath } from '../../shared/buildStats';

const AT = '2026-12-10T15:00:00Z';
const usage = { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 0, output_tokens: 5 };
const claudeLine = (id: string) => JSON.stringify({ timestamp: AT, message: { id, usage } });
const claudeMcpLine = () => JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'mcp__atlas_studio__find_route' }] } });
const codexMeta = (cwd: string) => JSON.stringify({ type: 'session_meta', payload: { cwd } });
const codexMcpEnd = (server: string) => JSON.stringify({ type: 'event_msg', payload: { item: { server, type: 'mcp_tool_call_end' } } });
const codexTc = (input: number, cached: number, output: number) =>
  JSON.stringify({ timestamp: AT, payload: { info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } } });
const geminiStep = () => JSON.stringify({ created_at: AT, input_tokens: 7, cache_read_tokens: 3, output_tokens: 2 });
const geminiMcp = (server: string) => JSON.stringify({ tool_calls: [{ name: 'call_mcp_tool', args: { ServerName: server, ToolName: 'find_route', Arguments: {} } }] });
const museStep = (id: string) => JSON.stringify({ id, recorded_at: Date.parse(AT) * 1000, payload: { event: { kind: 'model_completed', usage: { input_tokens: 110, cache_read_tokens: 100, cache_write_tokens: 0, output_tokens: 4 } } } });
const museMcp = (server: string) => JSON.stringify({ payload: { entries: [{ server_name: server, raw_tool_name: 'find_route' }] } });

const writeMuseIndex = (home: string, rows: Array<[string, string | null]>) => {
  const dir = join(home, '.local/share/muse');
  mkdirSync(dir, { recursive: true });
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
  const db = new DatabaseSync(join(dir, 'session-index.db'));
  db.exec('CREATE TABLE sessions (session_log_path TEXT, workspace_root TEXT)');
  const put = db.prepare('INSERT INTO sessions VALUES (?, ?)');
  for (const r of rows) put.run(...r);
  db.close();
};

let home = '';
afterEach(() => { if (home) rmSync(home, { recursive: true, force: true }); home = ''; });

describe('the shared Atlas placement rule', () => {
  it('places the Atlas folders and leaves other folders out', () => {
    for (const p of [
      '/Users/atlas/Developer/Code/Platforms/Atlas',
      '/Users/atlas/Developer/Code/Platforms/Atlas/local-api',
      '/Users/atlas/Developer/Code/Platforms/Atlas-worktrees/data',
      '/Users/atlas/Developer/Code/Platforms/Atlas-Internal/docs',
      '/Users/atlas/Developer/Code/Platforms/Atlas-editorial',
      '/Users/atlas/Developer/Agents/projects/atlas',
      '/Users/atlas/Developer/Agents/roles/atlas-manager',
    ]) expect(isAtlasPath(p)).toBe(true);
    for (const p of [
      '/Users/atlas', '/Users/atlas/Desktop', '/private/tmp', '/private/tmp/round',
      '/Users/atlas/Developer/Code/Products/Transit-Stats',
      '/Users/atlas/Developer/Agents/roles/transitstats-strategy',
      '/Users/atlas/.config/atlas-studio/muse-test',
    ]) expect(isAtlasPath(p)).toBe(false);
  });

  it('reads Claude project folders through the same rule', () => {
    expect(isAtlasPath(claudeFolderPath('-Users-atlas-Developer-Code-Platforms-Atlas-worktrees-data3'))).toBe(true);
    expect(isAtlasPath(claudeFolderPath('-Users-atlas-Developer-Code-Platforms-Atlas'))).toBe(true);
    expect(isAtlasPath(claudeFolderPath('-Users-atlas-Developer-Code-Platforms-Atlas-Internal'))).toBe(true);
    expect(isAtlasPath(claudeFolderPath('-Users-atlas-Developer-Code-Platforms-Atlas-editorial'))).toBe(true);
    expect(isAtlasPath(claudeFolderPath('-Users-atlas-Developer-Agents-roles-atlas-manager'))).toBe(true);
    expect(isAtlasPath(claudeFolderPath('-Users-atlas-Desktop'))).toBe(false);
    expect(isAtlasPath(claudeFolderPath('-private-tmp-odmcp'))).toBe(false);
  });

  it('names the Atlas MCP server and lets it place a session from anywhere', () => {
    expect(isAtlasMcpName('atlas-studio')).toBe(true);
    expect(isAtlasMcpName('atlas-studio-test')).toBe(true);
    expect(isAtlasMcpName('mcp__atlas_studio__find_route')).toBe(true);
    // The name Claude's logs really give the hosted server's tools, and its local copy's.
    expect(isAtlasMcpName('mcp__atlas-studio__route_frequency')).toBe(true);
    expect(isAtlasMcpName('mcp__atlas-studio-dev__find_route')).toBe(true);
    expect(isAtlasMcpName('mcp__claude_ai_Linear__get_issue')).toBe(false);
    expect(isAtlasMcpName('linear')).toBe(false);
    expect(atlasSessionCounts('/private/tmp', true)).toBe(true);
    expect(atlasSessionCounts('/private/tmp', false)).toBe(false);
    expect(atlasSessionCounts(null, false)).toBe(false);
    // Another project's folder: its Atlas MCP calls were for that project, not Atlas (CIV-6115, "where it worked on Atlas").
    expect(atlasSessionCounts('/Users/atlas/Developer/Code/Products/Transit-Stats', true)).toBe(false);
    expect(atlasSessionCounts(claudeFolderPath('-Users-atlas-Developer-Code-Products-Transit-Stats'), true)).toBe(false);
    expect(atlasSessionCounts('/Users/atlas', true)).toBe(true);
    expect(atlasSessionCounts('/Users/atlas/Developer/Code/Platforms/Atlas-worktrees/mcp', false)).toBe(true);
  });
});

describe('each tool’s placement evidence', () => {
  it('Codex: the first line’s cwd, or an MCP call’s server', () => {
    expect(codexPlace([codexMeta('/Users/atlas/Desktop'), codexMcpEnd('atlas-studio')]))
      .toEqual({ place: '/Users/atlas/Desktop', usedAtlasMcp: true });
    expect(codexPlace([codexMeta('/Users/atlas/Developer/Code/Platforms/Atlas-worktrees/mcp')]).usedAtlasMcp).toBe(false);
    expect(codexPlace([codexMeta('/private/tmp')])).toEqual({ place: '/private/tmp', usedAtlasMcp: false });
  });

  it('Gemini: the MCP call’s server name (its transcripts hold no folder)', () => {
    expect(geminiUsesAtlasMcp(geminiMcp('atlas-studio-test'))).toBe(true);
    expect(geminiUsesAtlasMcp(geminiMcp('linear'))).toBe(false);
    expect(geminiUsesAtlasMcp(geminiStep())).toBe(false);
  });

  it('Muse: a tool-call entry’s server name', () => {
    expect(museUsesAtlasMcp(museMcp('atlas-studio'))).toBe(true);
    expect(museUsesAtlasMcp(museMcp('linear'))).toBe(false);
  });

  it('Claude: an MCP tool call, whatever the folder', () => {
    expect(claudeUsesAtlasMcp(claudeMcpLine())).toBe(true);
    expect(claudeUsesAtlasMcp(claudeLine('msg_a'))).toBe(false);
    expect(claudeUsesAtlasMcp(JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'mcp__atlas-studio__list_agencies' }] } }))).toBe(true);
    // A typed message's content is text, not a list: it names no tool call, and must not stop the count (it did on this Mac's logs).
    expect(claudeUsesAtlasMcp(JSON.stringify({ message: { content: 'look up mcp__atlas-studio__route_now' } }))).toBe(false);
  });
});

describe('readBuildStats counts only Atlas sessions', () => {
  it('counts placed sessions per tool and leaves the rest out as unplaced', async () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-atlas-'));
    // Codex: a temp-folder round that used the Atlas MCP server counts; a plain Desktop session does not.
    const codexDir = join(home, '.codex/sessions/2026/12/10');
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(join(codexDir, 'round.jsonl'), [codexMeta('/private/tmp/round'), codexMcpEnd('atlas-studio'), codexTc(100, 60, 10)].join('\n'));
    writeFileSync(join(codexDir, 'plain.jsonl'), [codexMeta('/Users/atlas/Desktop'), codexTc(50, 0, 5)].join('\n'));
    // Gemini: only the transcript whose MCP call names the Atlas server counts.
    for (const [id, lines] of [['round', [geminiStep(), geminiMcp('atlas-studio-test')]], ['plain', [geminiStep()]]] as const) {
      const dir = join(home, `.gemini/antigravity-cli/brain/${id}/.system_generated/logs`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'transcript_full.jsonl'), lines.join('\n'));
    }
    // Muse: the session index places one session in a worktree; another counts by its MCP call alone; a third is unplaced.
    const museDir = join(home, '.local/share/muse/sessions/2026/12/10');
    mkdirSync(join(museDir, 'sess-a'), { recursive: true });
    mkdirSync(join(museDir, 'sess-b'), { recursive: true });
    mkdirSync(join(museDir, 'sess-c'), { recursive: true });
    writeFileSync(join(museDir, 'sess-a/session.jsonl'), museStep('a1'));
    writeFileSync(join(museDir, 'sess-b/session.jsonl'), [museStep('b1'), museMcp('atlas-studio')].join('\n'));
    writeFileSync(join(museDir, 'sess-c/session.jsonl'), museStep('c1'));
    writeMuseIndex(home, [
      [join(museDir, 'sess-a/session.jsonl'), '/Users/atlas/Developer/Code/Platforms/Atlas-worktrees/data'],
      [join(museDir, 'sess-b/session.jsonl'), null],
      [join(museDir, 'sess-c/session.jsonl'), '/Users/atlas'],
    ]);
    // Claude: a temp-folder session that used the Atlas MCP server counts, on the one "Other Atlas MCP sessions" row so the
    // Chats table adds up to the Claude figure; a plain Desktop one does not.
    const tmpProj = join(home, '.claude/projects/-private-tmp-odmcp');
    mkdirSync(tmpProj, { recursive: true });
    writeFileSync(join(tmpProj, 's1.jsonl'), [claudeLine('msg_m'), claudeMcpLine()].join('\n'));
    const deskProj = join(home, '.claude/projects/-Users-atlas-Desktop');
    mkdirSync(deskProj, { recursive: true });
    writeFileSync(join(deskProj, 's2.jsonl'), claudeLine('msg_p'));

    const out = await readBuildStats(home, join(home, 'ledger.json'), () => []);
    const byTool = (tool: string) => out.days.filter(d => d.tool === tool);
    // Two Muse steps count (10 new input each); Codex counts the round’s one step; Gemini the MCP transcript’s step.
    expect(byTool('Muse')).toEqual([{ tool: 'Muse', day: '2026-12-10', tokens: { input: 20, cacheRead: 200, cacheWrite: 0, output: 8 } }]);
    expect(byTool('Codex')).toEqual([{ tool: 'Codex', day: '2026-12-10', tokens: { input: 40, cacheRead: 60, cacheWrite: 0, output: 10 } }]);
    expect(byTool('Gemini')).toEqual([{ tool: 'Gemini', day: '2026-12-10', tokens: { input: 7, cacheRead: 3, cacheWrite: 0, output: 2 } }]);
    expect(byTool('Claude')).toEqual([{ tool: 'Claude', chat: 'Other Atlas MCP sessions', day: '2026-12-10', tokens: { input: 10, cacheRead: 100, cacheWrite: 0, output: 5 } }]);
    expect(out.unplaced).toEqual(expect.arrayContaining([
      { tool: 'Codex', tokens: { input: 50, cacheRead: 0, cacheWrite: 0, output: 5 } },
      { tool: 'Gemini', tokens: { input: 7, cacheRead: 3, cacheWrite: 0, output: 2 } },
      { tool: 'Muse', tokens: { input: 10, cacheRead: 100, cacheWrite: 0, output: 4 } },
      { tool: 'Claude', tokens: { input: 10, cacheRead: 100, cacheWrite: 0, output: 5 } },
    ]));
    expect(out.unplaced).toHaveLength(4);
  });

  it('recounts a saved day only where its logs still exist', async () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-recount-'));
    const codexDir = join(home, '.codex/sessions/2026/12/10');
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(join(codexDir, 'round.jsonl'), [codexMeta('/private/tmp/round'), codexMcpEnd('atlas-studio'), codexTc(100, 60, 10)].join('\n'));
    const ledger = join(home, 'ledger.json');
    // Dec 10 was saved counting every Codex session; its logs still exist, so the recount replaces it. Nov 1 has no logs.
    writeFileSync(ledger, JSON.stringify({
      days: [
        { tool: 'Codex', day: '2026-12-10', tokens: { input: 999, cacheRead: 0, cacheWrite: 0, output: 999 } },
        { tool: 'Claude', chat: 'data', day: '2026-11-01', tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 42 } },
      ],
      work: [],
    }));
    const out = await readBuildStats(home, ledger, () => []);
    expect(out.days.find(d => d.tool === 'Codex')?.tokens).toEqual({ input: 40, cacheRead: 60, cacheWrite: 0, output: 10 });
    expect(out.days.find(d => d.day === '2026-11-01')?.tokens.output).toBe(42);
    // The merge rule itself: a recounted day with no fresh row drops; an uncounted day never lowers.
    const row = (output: number) => ({ tool: 'Codex' as const, day: '2026-12-10', tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output } });
    expect(mergeLedger([row(9)], [], ['Codex||2026-12-10'])).toEqual([]);
    expect(mergeLedger([row(9)], [row(4)])).toEqual([row(9)]);
  });
});
