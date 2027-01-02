import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newRecord, outcomeText, stillOpen, type AskRecord, type Outcome } from '../ops/askCheck';
import { openStates } from '../ops/askCheckLinear';

// CIV-7759: the merge check also accepts a difference main already has, or one decided before, but only with the reviewer's proof.
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete (ENV as Record<string, string | undefined>)[k];
const REVIEW = '2026-12-20T15:00:00Z', BEFORE = '2026-12-19T15:00:00Z', AFTER = '2026-12-21T15:00:00Z';
const NONE = { hisWords: false, newWords: false, colourFilterOrNumber: false };
const RULING = 'https://linear.app/civic-minds/issue/CIV-5/a-title#comment-1679d228';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WHAT = 'the row sits 2 px lower';

let dir: string, repo: string, internal: string, main: string, branch: string, merged: string, pictures: string[];
const git = (at: string, when: string, ...args: string[]) => execFileSync('git', args, { cwd: at, encoding: 'utf8', env: { ...ENV, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } }).trim();
const commit = (at: string, file: string, text: string, when: string) => {
  mkdirSync(join(at, file, '..'), { recursive: true });
  writeFileSync(join(at, file), text); git(at, when, 'add', file); git(at, when, 'commit', '-qm', 'x');
  return git(at, when, 'rev-parse', 'HEAD');
};
const LOG = 'docs/product/decisions/2026-12.md';
const entry = (date: string, id: string, by: string) => `### ${date} — A made-up rule (${id})\n- Decided by: ${by}\n- Rule: x\n`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ask-proof-'));
  repo = join(dir, 'repo'); internal = join(dir, 'internal');
  for (const d of [repo, internal]) { mkdirSync(d); git(d, BEFORE, 'init', '-q', '-b', 'main'); }
  main = commit(repo, 'a', '1', BEFORE);
  git(repo, BEFORE, 'switch', '-q', '-c', 'b');
  branch = commit(repo, 'a', '2', BEFORE);
  git(repo, BEFORE, 'switch', '-q', 'main');
  git(repo, BEFORE, 'merge', '-q', '--no-ff', '-m', 'm', 'b');
  merged = git(repo, BEFORE, 'rev-parse', 'HEAD');
  const folder = join(repo, '.git/ask-checks/pictures');
  mkdirSync(folder, { recursive: true });
  pictures = ['main.png', 'branch.png'].map(n => join(folder, n));
  for (const p of [...pictures, join(dir, 'elsewhere.png')]) writeFileSync(p, PNG);
  writeFileSync(join(folder, 'text.png'), 'not a picture');
  writeFileSync(join(folder, 'old.png'), PNG); utimesSync(join(folder, 'old.png'), new Date(BEFORE), new Date(BEFORE));
  const first = entry('2026-12-18', 'CIV-1', 'Strategy, under CIV-1') + entry('2026-12-17', 'CIV-2', 'not recorded') + entry('2026-12-16', 'CIV-3', 'Ryan');
  commit(internal, LOG, first, BEFORE);
  // Written after the review started, one of them with an earlier date.
  commit(internal, LOG, entry('2026-12-18', 'CIV-4', 'Ryan') + first, AFTER);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const record = (outcome: Outcome | null, what = WHAT, over: Partial<AskRecord> = {}): AskRecord => {
  const r = newRecord({ id: 'CIV-9', title: 't', description: 'Ryan, 2026-12-10: "make the header smaller please".', comments: [] }, { name: 'b', commit: branch, patch: 'p' }, REVIEW);
  return { ...r, quotes: r.quotes.map(q => ({ ...q, result: 'PASS' as const, saw: 'seen' })), steps: r.steps.map(s => ({ ...s, saw: 'done' })), differences: [{ what, outcome }], ...over };
};
interface Ruling { body: string; createdAt: string; editedAt?: string }
/** All the records judged in one run, in the made-up repos, as the merge judges them. */
function judge(records: AskRecord[], ruling?: Ruling): string[][] {
  const input = join(dir, 'input.json'), script = join(dir, 'judge.mts');
  writeFileSync(input, JSON.stringify(records));
  writeFileSync(script, `import { readFileSync } from 'node:fs';
import { recordProblems } from ${JSON.stringify(resolve('scripts/ops/askCheck.ts'))};
import { rulings } from ${JSON.stringify(resolve('scripts/ops/askCheckProof.ts'))};
${ruling ? `rulings.set(${JSON.stringify(RULING)}, ${JSON.stringify(ruling)});` : ''}
console.log(JSON.stringify(JSON.parse(readFileSync(${JSON.stringify(input)}, 'utf8')).map(r => recordProblems(r, 'p', () => true))));`);
  return JSON.parse(execFileSync(resolve('node_modules/.bin/tsx'), [script], { cwd: repo, encoding: 'utf8', env: { ...ENV, ATLAS_INTERNAL_DIR: internal } })) as string[][];
}
const refused = (cases: Array<[AskRecord, string]>, ruling?: Ruling) => {
  const got = judge(cases.map(c => c[0]), ruling);
  cases.forEach(([, why], i) => expect(got[i], why).toEqual([expect.stringContaining(why)]));
};
const live = (over: object = {}, touches: object = NONE) => ({ live: { main, branch, pictures, ...over }, touches }) as Outcome;
const decided = (over: object = {}, touches: object = NONE) => ({ decided: { link: 'decisions/2026-12.md#CIV-1', by: 'Strategy', date: '2026-12-18', ...over }, touches }) as Outcome;

describe('the live version already does this', () => {
  it('passes with both commits and a picture of each, and still does after main is merged in', () => {
    expect(judge([record(live()), record(live({ main: main.slice(0, 7), branch: branch.slice(0, 7) })), record(live(), WHAT, { commit: merged, carried: [{ from: branch, to: merged }] as unknown as AskRecord['carried'] })])).toEqual([[], [], []]);
  });
  it('refuses it without its proof', () => {
    refused([
      [record(live({ main: undefined })), 'needs both commits'],
      [record(live({ branch: main })), 'but the review was of'],
      [record(live({ main: branch.replace(/^./, c => c === 'a' ? 'b' : 'a') })), 'isn\'t on main'],
      [record(live({ main: merged })), 'already holds this branch'],
      [record(live({ pictures: undefined })), 'needs two "pictures"'],
      [record(live({ pictures: [pictures[0], pictures[0]] })), 'needs two "pictures"'],
      [record(live({ pictures: [pictures[0], join(dir, 'none.png')] })), 'isn\'t there'],
      [record(live({ pictures: [pictures[0], join(dir, 'elsewhere.png')] })), 'could go missing'],
      [record(live({ pictures: [pictures[0], join(pictures[0], '../text.png')] })), 'isn\'t a picture'],
      [record(live({ pictures: [pictures[0], join(pictures[0], '../old.png')] })), 'older than the review'],
    ]);
  });
});

describe('already decided', () => {
  it('passes with an entry of either\'s, dated before the review', () => {
    expect(judge([record(decided()), record(decided({ link: 'decisions/2026-12.md#CIV-3', by: 'Ryan', date: '2026-12-16' }))])).toEqual([[], []]);
  });
  it('refuses it with nobody named, or without an entry from before the review that says so', () => {
    refused([
      [record(decided({ by: undefined })), 'doesn\'t say who decided it'],
      [record(decided({ by: 'the manager' })), 'doesn\'t say who decided it'],
      [record(decided({ date: undefined })), 'doesn\'t say when'],
      [record(decided({ link: undefined })), 'needs a "link"'],
      [record(decided({ by: 'Ryan' })), 'but the entry says Strategy'],
      [record(decided({ link: 'decisions/2026-12.md#CIV-2', date: '2026-12-17' })), 'but the entry says not recorded'],
      [record(decided({ date: '2026-12-01' })), 'which isn\'t in 2026-12.md'],
      [record(decided({ link: 'decisions/2026-12.md#CIV-4', by: 'Ryan' })), 'logged after the review started'],
      [record(decided({ link: 'decisions/2026-11.md#CIV-1' })), '2026-11.md, which couldn\'t be read'],
    ]);
  });
  it('takes Strategy\'s ruling on Linear only as it stood before the review', () => {
    const it_ = (over: object = {}) => record(decided({ link: RULING, date: '2026-12-19', ...over }));
    expect(judge([it_()], { body: 'Strategy: option 1.', createdAt: BEFORE })).toEqual([[]]);
    refused([[it_(), 'couldn\'t be read from Linear']]);
    refused([[it_(), 'doesn\'t name Strategy']], { body: 'Option 1.', createdAt: BEFORE });
    refused([[it_(), 'written or edited after the review']], { body: 'Strategy: option 1.', createdAt: BEFORE, editedAt: AFTER });
    refused([[it_({ date: '2026-12-21' }), 'written or edited after the review']], { body: 'Strategy: option 1.', createdAt: AFTER });
    refused([[it_({ date: '2026-12-18' }), 'that comment is of 2026-12-19'], [it_({ by: 'Ryan' }), 'link its entry in the decision log']], { body: 'Strategy: option 1.', createdAt: BEFORE });
  });
});

describe('what neither can settle', () => {
  it('refuses one that touches his words, adds words, or changes a colour, filter or number', () => {
    refused([live, decided].flatMap(make => [
      [record(make({}, { ...NONE, hisWords: true })), 'touches Ryan\'s own words'],
      [record(make({}, { ...NONE, newWords: true })), 'touches words added on screen'],
      [record(make({}, { ...NONE, colourFilterOrNumber: true })), 'touches a map colour'],
      [record(make({}, {})), 'doesn\'t say whether it touches'],
      // The reviewer said no, but the difference quotes him.
      [record(make(), 'it isn\'t "smaller" on phones'), 'touches Ryan\'s own words: "smaller"'],
    ] as Array<[AskRecord, string]>));
  });
  it('still refuses "a later commit explains it" and "not checked", and two outcomes at once', () => {
    refused([{ later: 'abc1234' }, 'not checked', { ...live(), ...decided() }].map(o => [record(o as unknown as Outcome), 'no outcome for']));
  });
  it('a plain-text outcome is refused with its own words, and doesn\'t stop the check (CIV-8155)', async () => {
    const r = record('FAIL: the count says nothing is there' as unknown as Outcome);
    refused([[r, `no outcome for: ${WHAT} ("FAIL: the count says nothing is there" isn't one the check accepts; needs`]]);
    expect(stillOpen(r)).toEqual([]);
    await expect(openStates([r])).resolves.toBeTypeOf('function');
  });
  it('says who decided in the comment on Linear', () => {
    expect(outcomeText(decided())).toBe('already decided by Strategy on 2026-12-18: decisions/2026-12.md#CIV-1');
    expect(outcomeText(live())).toContain(`main ${main.slice(0, 7)}, this branch ${branch.slice(0, 7)}`);
  });
});
