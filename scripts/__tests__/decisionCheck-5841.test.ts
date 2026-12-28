/**
 * CIV-5841: the past-decision check finds the two near-repeats that reached Ryan though already settled (CIV-4977, the
 * MCP page's name; CIV-5239, buses needed at recorded running times), on chunks shaped like find-rule's sources.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Chunk } from '../ops/findRule';
import { checkComment, checkedQuestions, checkQueries, POSTED_MARK, questionComment, type QueueItem, type QueueSources, settledHits } from '../ops/decisionCheck';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';

const chunks: Chunk[] = [
  { kind: 'linear', file: '~/.cache/atlas-find-rule/linear-answers.md', line: 318, text: '- CIV-4977 (2026-12-10, Rename the MCP product page to "MCP"): Ryan, 2026-12-10: "pls rename http://localhost:5182/products/mcp to just MCP".' },
  { kind: 'linear', file: '~/.cache/atlas-find-rule/linear-answers.md', line: 161, text: '- CIV-5239 (2026-12-12, Buses needed at recorded running times): Ryan, 2026-12-12 (through Questions): "I have absolutely no clue", then picked 1: Strategy and Product decide.' },
  { kind: 'docs', file: 'studies/2026-12-12-civ-5228-planner-roleplay.md', line: 97, text: '7. **Buses needed at recorded running times**, so a planner can see whether added cars would be enough.' },
  { kind: 'decisions', file: 'decisions/2026-12.md', line: 12, text: '### 2026-12-14 — History hides Winnipeg 18 Sep 2012 PM peak (CIV-5448)' },
];

describe('past-decision check (CIV-5841)', () => {
  it('searches the title, each option and the linked titles', () => {
    const q = checkQueries({ identifier: 'CIV-1', title: 'Decide: rename the MCP page', description: 'Options:\n1) Call it "Atlas MCP" everywhere\n2. Keep "Atlas Studio MCP"\nNot an option line', linkedTitles: ['Rename the MCP product page to "MCP"'] });
    expect(q).toEqual(['rename the MCP page', 'Call it "Atlas MCP" everywhere', 'Keep "Atlas Studio MCP"', 'Rename the MCP product page to "MCP"']);
  });
  it('finds the MCP page answer (CIV-4977) for a new item asking the same', () => {
    const hits = settledHits(chunks, { identifier: 'CIV-9001', title: 'Should the MCP product page be renamed to MCP?', description: '', linkedTitles: [] });
    expect(hits[0]?.line).toBe(318);
  });
  it('finds the buses-needed pick (CIV-5239), and leaves out a study that settles nothing', () => {
    const hits = settledHits(chunks, { identifier: 'CIV-9002', title: 'Buses needed: use recorded running times?', description: '', linkedTitles: [] });
    expect(hits.map(h => h.line)).toEqual([161]);
  });
  it('the comment names the item an answer is on, or says nothing matched', () => {
    const item = { identifier: 'CIV-9002', title: 'Buses needed at recorded running times', description: '', linkedTitles: [] };
    expect(checkComment(item, settledHits(chunks, item))).toContain('- CIV-5239 linear-answers.md:161 [linear]');
    expect(checkComment({ ...item, title: 'Colour of the night owl icon' }, [])).toContain('No settled rule, decision or recorded answer matches');
  });
});

/** One line of each settled kind, so the check has something to search. */
const sources: Chunk[] = [...chunks, { kind: 'rules', file: 'decisions/rules-x.md', line: 3, text: '- What: the night owl shows after midnight.' }];
const queued = (over: Partial<QueueItem>): QueueItem => ({ identifier: 'CIV-9001', title: 'A page name', description: '', linkedTitles: [], priority: 2, createdAt: '2026-12-20T10:00:00Z', labels: ['Lead', 'Chat: Studio'], question: null, ...over });
const run = (items: QueueItem[], over: Partial<QueueSources> = {}) => checkedQuestions({ items: async () => items, refreshAnswers: async () => null, chunks: () => sources, ...over });
const blocks = async (items: QueueItem[]) => { const r = await run(items); if ('refused' in r) throw new Error(r.refused); return r.blocks; };
const said = (body: string, createdAt: string) => ({ body, createdAt });

describe("CIV-5841: Questions' queue prints each question with its check, or no question", () => {
  it.each([
    ['CIV-4977', 'Should the MCP product page be renamed to just MCP?', 318],
    ['CIV-5239', 'Should buses needed use recorded running times?', 161],
  ])("shows %s's past answer under a question worded in the newest comment", async (id, question, line) => {
    const [block] = await blocks([queued({ question: said(`**For Ryan:** ${question}\n\n1. Yes (Recommended). Upside: clearer.\n2. No.`, '2026-12-27T10:00:00Z') })]);
    expect(block).toContain(question);
    expect(block).toMatch(new RegExp(`- ${id} linear-answers\\.md:${line} \\[linear\\]`));
    expect(block.indexOf(question)).toBeLessThan(block.indexOf(POSTED_MARK));
  });

  it('gives the priority, the Chat label and the time of the question', async () => {
    const [block] = await blocks([queued({ question: said('Which one?', '2026-12-27T10:05:00Z') })]);
    expect(block).toContain('CIV-9001 · High · Chat: Studio · A page name');
    expect(block).toContain('2026-12-27 10:05 UTC');
  });

  it('puts the highest priority first, none last, then the oldest', async () => {
    const order = await blocks([
      queued({ identifier: 'CIV-1', priority: 0, createdAt: '2026-01-01T00:00:00Z' }), queued({ identifier: 'CIV-2', priority: 3 }),
      queued({ identifier: 'CIV-3', priority: 1 }), queued({ identifier: 'CIV-4', priority: 3, createdAt: '2026-12-01T00:00:00Z' })]);
    expect(order.map(b => /CIV-\d/.exec(b)![0])).toEqual(['CIV-3', 'CIV-4', 'CIV-2', 'CIV-1']);
  });

  it.each<[string, Partial<QueueSources>]>([
    ['Linear is unreachable', { items: async () => { throw new Error('fetch failed'); } }],
    ["Ryan's answers can't be brought up to date", { refreshAnswers: async () => 'WARNING: the refresh failed' }],
    ['the refresh itself throws', { refreshAnswers: async () => { throw new Error('no key'); } }],
    ['the decision log is missing', { chunks: () => sources.filter(c => c.kind !== 'decisions') }],
    ['the settled rules are missing', { chunks: () => sources.filter(c => c.kind !== 'rules') }],
    ["the copy of Ryan's answers is empty", { chunks: () => sources.filter(c => c.kind !== 'linear') }],
  ])('shows no question when %s', async (_why, broken) => {
    const r = await run([queued({ question: said('Which one?', '2026-12-27T10:00:00Z') })], broken);
    expect(r).toEqual({ refused: expect.stringMatching(/./) });
    expect(JSON.stringify(r)).not.toContain('Which one?');
  });

  it('checks an item again when a new question follows an older check', async () => {
    const comments = [said(`${POSTED_MARK} for CIV-9001: old`, '2026-12-20T10:00:00Z'), said('Which colour?', '2026-12-19T10:00:00Z'), said('Should buses needed use recorded running times?', '2026-12-27T10:00:00Z')];
    const [block] = await blocks([queued({ question: questionComment(comments) })]);
    expect(block).toContain('CIV-5239 linear-answers.md:161');
    expect(block).not.toContain('Which colour?');
  });

  it('a posted check newer than the question is not taken for the question', () => {
    expect(questionComment([said('Which colour?', '2026-12-19T10:00:00Z'), said(`${POSTED_MARK} for CIV-9001: x`, '2026-12-20T10:00:00Z')])?.body).toBe('Which colour?');
    expect(questionComment([])).toBeNull();
  });

  it("a settled answer isn't pushed off the list by other notes with the same words", () => {
    const notes = Array.from({ length: 30 }, (_, i): Chunk => ({ kind: 'agents', file: 'notes.md', line: i, text: 'Buses needed: use recorded running times "every single time here"' }));
    expect(settledHits([...notes, ...chunks], queued({ title: 'Buses needed: use recorded running times?' })).map(h => h.line)).toEqual([161]);
  });

  it('the command prints only what the check returned, and posts nothing', () => {
    const cli = readFileSync('scripts/ops/decision-check.ts', 'utf8');
    expect(cli).toContain('NO QUESTIONS SHOWN');
    expect(cli).not.toContain('mutation');
    expect(cli.match(/console\.\w+\(/g)).toHaveLength(3); // usage, refused, the blocks
  });

  it('no timed job runs it', () => {
    expect(TIMED_JOBS.some(j => j.workflow === 'decision-check.yml')).toBe(false);
    expect(existsSync('.github/workflows/decision-check.yml')).toBe(false);
  });
});
