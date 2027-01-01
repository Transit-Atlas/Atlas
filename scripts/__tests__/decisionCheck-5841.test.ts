/**
 * CIV-5841: the past-decision check finds the two near-repeats that reached Ryan though already settled (CIV-4977, the
 * MCP page's name; CIV-5239, buses needed at recorded running times), on chunks shaped like find-rule's sources.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Chunk, linearAnswersFile } from '../ops/findRule';
import { refreshLinearAnswers } from '../ops/findRuleLinear';
import { checkComment, checkedQuestions, checkQueries, MAX_PRINTED, POSTED_MARK, printable, type QueueItem, type QueueSources, settledHits, whatIsAsked } from '../ops/decisionCheck';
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
const queued = (over: Partial<QueueItem>): QueueItem => ({ identifier: 'CIV-9001', title: 'A page name', description: '', linkedTitles: [], priority: 2, createdAt: '2026-12-20T10:00:00Z', labels: ['Lead', 'Chat: Studio'], asked: { question: null, notes: [] }, ...over });
const run = (items: QueueItem[], over: Partial<QueueSources> = {}) => checkedQuestions({ items: async () => items, refreshAnswers: async () => null, refreshLog: async () => null, chunks: () => sources, ...over });
const blocks = async (items: QueueItem[]) => { const r = await run(items); if ('refused' in r) throw new Error(r.refused); return r.blocks.map(b => b.text); };
const said = (body: string, createdAt: string) => ({ body, createdAt });
const asking = (body: string) => whatIsAsked([said(`For Ryan to look at: ${body}`, '2026-12-27T10:05:00Z')]);

describe("CIV-5841: Questions' queue prints each question with its check, or no question", () => {
  it.each([
    ['CIV-4977', 'Should the MCP product page be renamed to just MCP?', 318],
    ['CIV-5239', 'Should buses needed use recorded running times?', 161],
  ])("shows %s's past answer under a question worded in the newest comment", async (id, question, line) => {
    const [block] = await blocks([queued({ asked: asking(`${question}\n\n1. Yes (Recommended). Upside: clearer.\n2. No.`) })]);
    expect(block).toContain(question);
    expect(block).toMatch(new RegExp(`- ${id} linear-answers\\.md:${line} \\[linear\\]`));
    expect(block.indexOf(POSTED_MARK)).toBeLessThan(block.indexOf(`look at: ${question}`)); // cut short, a check is left without its question, never the reverse
  });

  it('gives the priority, the Chat label and the time of the question', async () => {
    const [block] = await blocks([queued({ asked: asking('Which one?') })]);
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
    ["the decision log can't be brought up to date", { refreshLog: async () => 'not a fast-forward' }],
    ['the refresh itself throws', { refreshAnswers: async () => { throw new Error('no key'); } }],
    ['the decision log is missing', { chunks: () => sources.filter(c => c.kind !== 'decisions') }],
    ['the settled rules are missing', { chunks: () => sources.filter(c => c.kind !== 'rules') }],
    ["the copy of Ryan's answers is empty", { chunks: () => sources.filter(c => c.kind !== 'linear') }],
  ])('shows no question when %s', async (_why, broken) => {
    const r = await run([queued({ asked: asking('Which one?') })], broken);
    expect(r).toEqual({ refused: expect.stringMatching(/./) });
    expect(JSON.stringify(r)).not.toContain('Which one?');
  });

  it('checks an item again when a new question follows an older check', async () => {
    const comments = [said(`${POSTED_MARK} for CIV-9001: old`, '2026-12-20T10:00:00Z'), said('For Ryan to look at: Which colour?', '2026-12-19T10:00:00Z'), said('For Ryan to look at: Should buses needed use recorded running times?', '2026-12-27T10:00:00Z')];
    const [block] = await blocks([queued({ asked: whatIsAsked(comments) })]);
    expect(block).toContain('CIV-5239 linear-answers.md:161');
    expect(block).not.toContain('Which colour?');
  });

  it('prints the question under a newer note, with the note', async () => {
    const [block] = await blocks([queued({ asked: whatIsAsked([said('**Strategy: stays with Ryan.** It goes third.', '2026-12-27T10:00:00Z'), said('**Pay for more jobs?**\n\n1. Yes.\n2. No.', '2026-12-26T10:00:00Z')]) })]);
    expect(block).toContain('THE QUESTION (2026-12-26 10:00 UTC)\n**Pay for more jobs?**');
    expect(block).toContain('SAID SINCE (2026-12-27 10:00 UTC)\n**Strategy: stays with Ryan.**');
  });

  it('a newer comment with options never hides an older question, and is printed whole', async () => {
    const reworded = `**This wording replaces the one above.** Delete the old keys?\n\n1. Yes.\n2. No. ${'x'.repeat(900)} END`;
    const [block] = await blocks([queued({ asked: whatIsAsked([said(reworded, '2026-12-27T10:00:00Z'), said('For Ryan to look at: Which keys go?', '2026-12-26T10:00:00Z')]) })]);
    expect(block).toContain('Which keys go?');
    expect(block).toContain(reworded);
  });

  it('finds a question with its options in one sentence, and prints the newest note whole', async () => {
    const note = `Goes second. ${'x'.repeat(900)} Correction: the price is $5.`;
    const [block] = await blocks([queued({ asked: whatIsAsked([said(note, '2026-12-27T10:00:00Z'), said('Should we (1) pay for more jobs or (2) wait?', '2026-12-26T10:00:00Z')]) })]);
    expect(block).toContain('THE QUESTION (2026-12-26 10:00 UTC)\nShould we (1) pay');
    expect(block).toContain('Correction: the price is $5.');
  });

  it('a note that only mentions step 1 is not taken for the question', () => {
    const real = said('Which one?\n\n1. Green.\n2. Blue.', '2026-12-26T10:00:00Z');
    expect(whatIsAsked([said('I finished step 1. Should the manager merge it?', '2026-12-27T10:00:00Z'), real]).question).toEqual(real);
  });

  it('keeps a question written under a posted check in the same comment', () => {
    const check = checkComment({ identifier: 'CIV-9001', title: 'x', description: '', linkedTitles: [] }, []); // with nothing found, the check still has its end line
    expect(whatIsAsked([said(`${check}\n\nFor Ryan to look at: Which colour?`, '2026-12-20T10:00:00Z')]).question?.body).toBe('For Ryan to look at: Which colour?');
  });

  it('says so when no comment asks, and gives the description and the newest comment', async () => {
    const [block] = await blocks([queued({ description: 'Pick one of the drafts.', asked: whatIsAsked([said('Where this stands.', '2026-12-14T10:00:00Z')]) })]);
    expect(block).toMatch(/NO COMMENT ASKS A QUESTION[\s\S]*Pick one of the drafts\.[\s\S]*NEWEST COMMENT[\s\S]*Where this stands\./);
  });

  it('a posted check, or a whole posted block, is not taken for the question', async () => {
    const question = said('For Ryan to look at: Which colour?', '2026-12-19T10:00:00Z');
    const [block] = await blocks([queued({ asked: whatIsAsked([question]) })]);
    for (const posted of [`${POSTED_MARK} for CIV-9001: x`, block]) expect(whatIsAsked([question, said(posted, '2026-12-20T10:00:00Z')])).toEqual({ question, notes: [] });
    expect(whatIsAsked([said(`${question.body}\n\n${POSTED_MARK} for CIV-9001: x`, '2026-12-20T10:00:00Z')]).question?.body).toBe(question.body);
  });

  it('the question itself is not shown as its own past answer, but an earlier answer on the item is', () => {
    const own = (line: number, text: string): Chunk => ({ kind: 'linear', file: 'linear-answers.json', line, text: `- CIV-9001 (2026-12-27, A page name): ${text}` });
    const item = queued({ title: 'Which colour should the page name be?', asked: asking('Which colour should the page name be?') });
    expect(settledHits([own(1, 'For Ryan to look at: Which colour should the page name be?'), own(2, 'Ryan picked 1 on the page name colour: green')], item).map(h => h.line)).toEqual([2]);
  });

  it('prints whole blocks up to the limit and names the items left', () => {
    const block = (id: string) => ({ id, text: id.padEnd(MAX_PRINTED / 2 - 10, '.') });
    const out = printable([block('CIV-1'), block('CIV-2'), block('CIV-3')]);
    expect(out.length).toBeLessThan(MAX_PRINTED + 300);
    expect(out).toMatch(/1 more, not shown .* decision-check -- CIV-3$/);
    expect(printable([block('CIV-1')])).toMatch(/End: 1 shown\.$/);
  });

  it("a partly answered query fails the refresh and leaves the saved answers alone", async () => {
    const home = mkdtempSync(join(tmpdir(), 'civ5841-'));
    const file = linearAnswersFile(home);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '[{"id":"a","createdAt":"2026-12-01","text":"- CIV-1 (x): Ryan picked 1"}]');
    const reply = { errors: [{ message: 'timed out' }], data: { comments: { nodes: [{ id: 'a', body: 'Ryan picked 1', createdAt: '2026-12-01', issue: null }], pageInfo: { hasNextPage: false, endCursor: null } } } };
    const warning = await refreshLinearAnswers({ home, maxAgeMs: 0, now: Date.now() + 1000, key: () => 'k', fetchImpl: (async () => new Response(JSON.stringify(reply))) as typeof fetch });
    expect(warning).toContain('answered in part');
    expect(readFileSync(file, 'utf8')).toContain('Ryan picked 1');
    rmSync(home, { recursive: true });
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
