import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchNotVisible, briefOf, canMoveFigures, itemsOf, MERGED, newRecord, partOf, recordComment, recordProblems, ryanQuotes, saysNotVisible, shownChanges, stillOpen, STEPS, type AskItem, type AskRecord, type Difference } from '../ops/askCheck';

// CIV-6029: a visible change isn't merged while a difference from Ryan's ask has no outcome. The cases are real ones,
// with the item text and the reviewer's report as they were (CIV-6027's study).
const BRANCH = { name: 'b', commit: 'abcdef1234', patch: 'p1' };
const AT = '2026-12-13T00:42:00Z';
const open = () => true;
const item = (id: string, title: string, description: string, comments: string[] = []): AskItem =>
  ({ id, title, description, comments: comments.map((body, i) => ({ body, createdAt: `2026-12-14T0${i}:00:00Z` })) });
/** The record a reviewer who passed everything would leave, with the differences they wrote down. */
const passed = (it_: AskItem, differences: Difference[]): AskRecord => {
  const r = newRecord(it_, BRANCH, AT);
  return { ...r, quotes: r.quotes.map(q => ({ ...q, result: 'PASS' as const, saw: 'seen on screen' })), steps: r.steps.map(s => ({ ...s, saw: 'done' })), differences, noDifferences: !differences.length };
};
const noOutcome = (what: string): Difference => ({ what, outcome: null });

const CIV_5297 = item('CIV-5297', 'Studio\'s Live route card uses the same card as the Live app',
  'Ryan, 2026-12-12, with a screenshot of the Live app\'s route card for Burlington Transit 1 Plains-Fairview (a back link, the hour chart with PM peak highlighted, then "Southbound / to Hamilton / 3 buses › / live 13–25 min / schedule 14 min"): "like should the live card ui in studio look more like this for example"',
  ['Ryan\'s answer (Questions chat, 2026-12-12).\n1. Yes, the same card (Recommended).\n\nHis exact words: "1"']);
const CIV_5554 = item('CIV-5554', 'Studio Live network card is messy: 4 separate notices',
  'Ryan, 2026-12-14, on the Studio Live (YRT) network card: "this is sitll so messy 4 different notices". The card shows, in order:\n1. "All routes · Evening ·"',
  ['Ryan, 2026-12-14 (screenshot): "it literally says \\"All routes · Evening\\" twice too omfg".',
    'Ryan, 2026-12-14, when told the "All routes · Evening" card is Live\'s agency card: "lmfao well it does not look like an agency card whatsoever".']);
const CIV_3188 = item('CIV-3188', 'No-data panel: name agencies and word it like the rest of the app', 'Two gaps against his words remain.');
const CIV_5469 = item('CIV-5469', 'Studio Live: "live 27 min" doesn\'t say what it is',
  'Ryan, 2026-12-13, on localhost:5182/studio/live/yrt/605 (midday): "what does \'live 27 min\' mean" and "why is the word \'live\' there". Then: "There is so many issues".',
  ['**Ryan\'s answer (Questions chat, 2026-12-13): "1"**, confirmed as "whatever option 1 is which i said 1 for lol"\n1. "27 min apart now" over "scheduled 21 min apart" (Recommended)']);

// CIV-6907: CIV-6889's quote was replaced by his later "1", and the record had nowhere to say what 1 was.
describe('a quote replaced by a bare pick (CIV-6907)', () => {
  const CIV_6889 = item('CIV-6889', 'Remove the combined page', 'Ryan, 2026-12-20: "keep the old version for now too".', ['Ryan\'s answer: "1"\n1. Remove it now (Recommended)']);
  const replaced = (by: Partial<AskRecord['quotes'][number]>): AskRecord => {
    const r = passed(CIV_6889, []);
    return { ...r, quotes: r.quotes.map((q, i) => i ? q : { ...q, result: 'FAIL' as const, ...by }) };
  };
  it('passes with the words of what he picked, and the comment names them', () => {
    const r = replaced({ replacedBy: '1', replacedByOption: 'Remove it now' });
    expect(recordProblems(r, 'p1', open)).toEqual([]);
    expect(recordComment(r)).toContain('replaced by "1" (Remove it now)');
  });
  it('refuses the bare pick alone, and an option that is not on the item', () => {
    expect(recordProblems(replaced({ replacedBy: '1' }), 'p1', open)).toEqual([expect.stringContaining('add "replacedByOption"')]);
    expect(recordProblems(replaced({ replacedBy: '1', replacedByOption: 'Keep both' }), 'p1', open)).toEqual([expect.stringContaining('says he picked "Keep both"')]);
  });
});

describe('replaying the old cases', () => {
  it('refuses CIV-5297: "it has no bus list" is written down but nobody settled it', () => {
    const chevron = 'Live shows a "›" after the bus counts and Studio doesn\'t. In Live it opens the bus list, which Studio doesn\'t have';
    const r = passed(CIV_5297, [noOutcome(chevron), noOutcome('Studio\'s back link says "Back to Burlington Transit" and Live\'s says "Back to Live"')]);
    expect(recordProblems(r, 'p1', open)).toEqual([expect.stringContaining(`no outcome for: ${chevron}`), expect.stringContaining('no outcome for: Studio\'s back link')]);
  });
  it('refuses "context" as an outcome, however it is written', () => {
    for (const outcome of ['context', { context: 'Studio has no bus list' }, { ryan: 'context difference' }, { ryan: '' }, { ryan: '1' }, { open: 'context' }]) {
      expect(recordProblems(passed(CIV_5297, [{ what: 'no bus list', outcome: outcome as Difference['outcome'] }]), 'p1', open), JSON.stringify(outcome)).toHaveLength(1);
    }
  });
  it('refuses CIV-5554: the card lacks the back link, region line and flag', () => {
    const r = passed(CIV_5554, [noOutcome('The main map\'s card also has a "← Back to map" link, a region subtitle and a flag icon, which Studio doesn\'t show')]);
    expect(recordProblems(r, 'p1', open)).toEqual([expect.stringContaining('no outcome for: The main map\'s card')]);
  });
  it('refuses CIV-3188: closed with two gaps against his words', () => {
    expect(recordProblems(passed(CIV_3188, [noOutcome('gap one'), noOutcome('gap two')]), 'p1', open)).toHaveLength(2);
  });
  it('passes CIV-5469, whose one difference went to an item', () => {
    const r = passed(CIV_5469, [{ what: 'limited-service rows keep their old wording', outcome: { open: 'CIV-9001' } }]);
    expect(recordProblems(r, 'p1', open)).toEqual([]);
    expect(stillOpen(r)).toEqual(['limited-service rows keep their old wording (CIV-9001)']);
  });
});

describe('the record', () => {
  it('takes his words only from the item, and wants a bare pick to say what was picked', () => {
    const accept = (ryan: string, option?: string) => recordProblems(passed(CIV_5297, [{ what: 'd', outcome: { ryan, ...(option ? { option } : {}) } }]), 'p1', open);
    expect(accept('fine, leave it')).toEqual([expect.stringContaining('isn\'t in his words on CIV-5297')]);
    expect(accept('1')).toEqual([expect.stringContaining('alone')]);
    expect(accept('1', 'no bus list in Studio')).toEqual([expect.stringContaining('isn\'t on CIV-5297')]);
    expect(accept('1', 'Yes, the same card')).toEqual([]);
  });
  it('is refused when older than the branch, unjudged, failed, unfinished or silent about differences', () => {
    const good = passed(CIV_5469, []);
    expect(recordProblems(good, 'p1', open)).toEqual([]);
    expect(recordProblems(good, 'p2', open)).toEqual([expect.stringContaining('older version')]);
    expect(recordProblems({ ...good, quotes: [{ ...good.quotes[0], result: 'FAIL' }, ...good.quotes.slice(1)] }, 'p1', open)).toEqual([expect.stringContaining('not met')]);
    expect(recordProblems({ ...good, steps: good.steps.slice(1) }, 'p1', open)).toEqual([`step not done: ${STEPS[0]}`]);
    expect(recordProblems({ ...good, noDifferences: false }, 'p1', open)).toHaveLength(1);
    expect(recordProblems(newRecord(CIV_5469, BRANCH, AT), 'p1', open).length).toBeGreaterThan(STEPS.length);
  });
  it('refuses a closed item, and one it couldn\'t read', () => {
    const r = passed(CIV_5469, [{ what: 'd', outcome: { open: 'CIV-1' } }]);
    expect(recordProblems(r, 'p1', () => false)).toEqual([expect.stringContaining('closed')]);
    expect(recordProblems(r, 'p1', () => null)).toEqual([expect.stringContaining('couldn\'t be read')]);
  });
});

describe('lines we write for Ryan (CIV-7004)', () => {
  // As they stand on CIV-6940, CIV-6917 and CIV-6859.
  const DRAFT = 'Route cards no longer have rows for places a route\'s buses don\'t go to at that time of day.';
  const item = (...bodies: string[]): AskItem => ({ ...CIV_5469, title: 'LA Metro 720', description: 'No words of his here.', comments: bodies.map((body, i) => ({ body, createdAt: `2026-12-2${i}T00:00:00.000Z` })) });
  it('never takes a draft for his words', () => {
    for (const line of [`**For Ryan, one line when it ships:** "${DRAFT}"`, `* **The sentence for Ryan becomes:** "${DRAFT}"`, `The manager can tell Ryan: "${DRAFT}"`, `Correction to Ryan's question: "${DRAFT}"`])
      expect(ryanQuotes(line), line).toEqual([]);
    expect(newRecord(item(`**For Ryan, one line when it ships:** "${DRAFT}"`), BRANCH, AT).quotes.map(q => q.words)).toEqual(['LA Metro 720']);
  });
  it('still takes his answer, his own rule and his plain words', () => {
    for (const line of ['Asked Ryan, who picked "fold them".', 'According to Ryan: "fold them"', 'No question for Ryan: this follows his Dec 7 rule ("fold them").', 'Ryan, Dec 23: "fold them"', 'Ryan\'s exact words: "fold them"'])
      expect(ryanQuotes(line), line).toEqual(['fold them']);
  });
  it('lets a failed draft on an older record go, but not a record with nothing else on it', () => {
    const r = { ...passed(item(`For Ryan, one line: "${DRAFT}"`, 'Ryan: "fold them"'), []), notTaken: undefined }; // older: from before the second list (CIV-7687)
    const failed = { words: DRAFT, from: 'comment of 2026-12-20', result: 'FAIL' as const, saw: 'one row left' };
    expect(recordProblems({ ...r, quotes: [failed, ...r.quotes] }, 'p1', open)).toEqual([]);
    expect(recordProblems({ ...r, quotes: [failed] }, 'p1', open)).toEqual([expect.stringContaining('missing from the check: "fold them"'), expect.stringContaining('not his words')]);
  });
});

describe('the reviewer\'s brief', () => {
  it('finds his words on the item and in its comments, and not the labels around them', () => {
    expect(newRecord(CIV_5297, BRANCH, AT).quotes.map(q => q.words)).toEqual(['like should the live card ui in studio look more like this for example', '1']);
    expect(newRecord(CIV_5554, BRANCH, AT).quotes.map(q => q.words)).toEqual(['this is sitll so messy 4 different notices', 'it literally says "All routes · Evening" twice too omfg', 'lmfao well it does not look like an agency card whatsoever']);
    expect(newRecord(CIV_5469, BRANCH, AT).quotes.map(q => q.words)).toEqual(['what does \'live 27 min\' mean', 'why is the word \'live\' there', 'There is so many issues', '1', 'whatever option 1 is which i said 1 for lol']);
    expect(ryanQuotes('The card says "All routes" twice.')).toEqual([]);
  });
  it('carries every quote, every step and the whole item', () => {
    const r = newRecord(CIV_5554, BRANCH, AT);
    const brief = briefOf(r, '/x/CIV-5554.json', 1);
    // CIV-6221: a check passed a hint box its card had cut off.
    expect(brief).toContain('Open every hover or hint box too');
    for (const part of [...r.quotes.map(q => q.words), ...STEPS, CIV_5554.description]) expect(brief).toContain(part);
  });
});

describe('what counts as visible', () => {
  const diff = (path: string, ...lines: string[]) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n${lines.join('\n')}`;
  it('sees new words, tags and styles, and lets moved code cancel out', () => {
    expect(shownChanges(diff('src/a.tsx', '-  <p className="x y">Old words here</p>', '+  <p className="x y">New words here</p>'))).not.toEqual([]);
    expect(shownChanges(`${diff('src/a.tsx', '-  <p className="x y">Same words</p>')}\n${diff('src/b.tsx', '+  <p className="x y">Same words</p>')}`)).toEqual([]);
    expect(shownChanges(diff('src/a.css', '-  color: red;', '+  color: blue;'))).not.toEqual([]);
    expect(shownChanges(diff('src/a.ts', '-const a = one();', '+const a = two();'))).toEqual([]);
    expect(shownChanges(diff('pipeline/a.ts', '+const a = "new words here";'))).toEqual([]);
  });
  // CIV-6521: CIV-6418 was stopped because removing `selectedModes: Set<number>;` from a .tsx Props type read as a tag.
  it('reads a type argument as code, not a tag, and still sees a real tag', () => {
    for (const line of ['  selectedModes: Set<number>;', '  const [a, setA] = useState<string | null>(null);', '  rows: Array<Row>[];', '  const m = new Map<string, Feature>();'])
      expect(shownChanges(diff('src/a.tsx', `-${line}`)), line).toEqual([]);
    for (const line of ['  return <Card x={1} />;', '  {open && <Panel>', '  const el = (<div className="x">'])
      expect(shownChanges(diff('src/a.tsx', `+${line}`)), line).not.toEqual([]);
  });
  // CIV-6521: CIV-6370 was stopped because a file path built in a template (`${prefix(a, b)}/${slug}.json`) read as words.
  it('reads the ${...} parts of a template literal as code, and still sees its own words', () => {
    for (const line of ['  return `${agencyPrefixFor(pointer, slug)}/${slug}${suffix}.json`;', "  const k = `${p.replace(/\\/$/, '')}/${name(slug, part)}`;"])
      expect(shownChanges(diff('shared/a.ts', `+${line}`)), line).toEqual([]);
    for (const line of ['  const t = `${n} routes run every ${x} min`;', '  return `No service on ${day}`;'])
      expect(shownChanges(diff('src/a.ts', `+${line}`)), line).not.toEqual([]);
  });
  it('knows which files can change a figure', () => {
    expect(['pipeline/a.ts', 'config/a.json', 'shared/rules/a.ts', 'shared/__tests__/a.test.ts', 'src/a.tsx', 'scripts/a.ts'].filter(canMoveFigures)).toEqual(['pipeline/a.ts', 'config/a.json', 'shared/rules/a.ts']);
    // CIV-7905: the MCP's answers are figures too, but not its tests, fixtures, gate samples or notes.
    const mcp = ['mcp/tools.ts', 'mcp/atlasData/night.ts', 'workers/atlas-mcp/src/index.ts', 'local-api/liveFiles.ts'];
    expect([...mcp, 'mcp/store.test.ts', 'mcp/__fixtures__/a.json', 'mcp/gate/calls.json', 'mcp/README.md', 'mcp/run-round.py', 'workers/atlas-site-test/src/index.ts', 'local-api/analytics.ts'].filter(canMoveFigures)).toEqual(mcp);
  });
  it('reads the commit line', () => {
    expect(saysNotVisible('Split the file\n\nVisible: no - moves code only')).toBe('moves code only');
    expect(saysNotVisible('Visible: no')).toBeNull();
  });
  // CIV-6826: CIV-6453's stop-card change passed as "memory only", an older commit's line.
  it('reads a "Visible: no" line as speaking for its own commit only', () => {
    const no = { sha: 'aaa', message: 'CIV-1: share a list\n\nVisible: no - memory only', canShow: true };
    const unsaid = { sha: 'bbb', message: 'CIV-1: stop cards leave out arrivals', canShow: true };
    const yes = { sha: 'ccc', message: 'CIV-1: figures\n\nVisible: yes - stop card figures', canShow: false };
    expect(branchNotVisible([no])).toEqual({ why: 'memory only', unsaid: [], yes: [] });
    expect(branchNotVisible([unsaid, no])).toEqual({ why: null, unsaid: ['bbb'], yes: [] });
    expect(branchNotVisible([no, unsaid])).toMatchObject({ why: null, unsaid: ['bbb'] });
    expect(branchNotVisible([no, yes])).toEqual({ why: null, unsaid: [], yes: ['ccc'] });
    expect(branchNotVisible([no, { ...unsaid, canShow: false }]).why).toBe('memory only');
    expect(branchNotVisible([no, { ...no, sha: 'ddd', message: 'x\n\nVisible: no - moves code only' }]).why).toBe('memory only; moves code only');
    expect(branchNotVisible([]).why).toBeNull();
  });
  it('sees a notice whose words include "from", and still skips a re-export', () => {
    expect(shownChanges(diff('shared/noticeCopy/a.ts', '+export const n = (p: string) => `No routes pick up riders here from ${p}.`;'))).not.toEqual([]);
    for (const line of ["+export { a, b } from './long name';", '+export * from "./x y";', "+export type { A } from './a b';"]) expect(shownChanges(diff('shared/a.ts', line)), line).toEqual([]);
  });
});

describe('merge-ready.sh', { timeout: 60_000 }, () => {
  let dir: string, repo: string;
  const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
  const write = (f: string, text: string) => { mkdirSync(join(repo, f, '..'), { recursive: true }); writeFileSync(join(repo, f), text); };
  const merge = (...args: string[]) => spawnSync('bash', [resolve('scripts/ops/merge-ready.sh'), ...args], {
    cwd: repo, encoding: 'utf8', env: { ...ENV, ATLAS_TOOLS_DIR: join(dir, 'tools'), MERGE_READY_LOCK: join(dir, 'lock'), ATLAS_CHATS_FILE: join(dir, 'none'), ASK_CHECK_STATES_FILE: join(dir, 'states.json') },
  });
  const branch = (text: string, message: string) => { git('switch', '-q', '-c', 'b', 'main'); write('src/card.tsx', text); git('commit', '-qam', message); git('switch', '-q', 'main'); };
  /** A finished check of branch b, as it stands now. */
  const record = (it_: AskItem, differences: Difference[]) => {
    const patch = execFileSync(resolve('node_modules/.bin/tsx'), ['-e', `import { branchChange } from ${JSON.stringify(resolve('scripts/ops/askCheckGit.ts'))}; console.log(branchChange('b', 'CIV-1').patch)`], { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
    write(`.git/ask-checks/${it_.id}.json`, JSON.stringify({ ...passed(it_, differences), patch, commit: git('rev-parse', 'b') }));
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ask-check-'));
    repo = join(dir, 'repo');
    mkdirSync(repo); mkdirSync(join(dir, 'tools'));
    for (const name of ['run-checks.sh', 'run-heavy.sh']) writeFileSync(join(dir, 'tools', name), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
    writeFileSync(join(dir, 'states.json'), JSON.stringify({ 'CIV-9001': true, 'CIV-9002': false }));
    git('init', '-q', '-b', 'main');
    write('src/card.tsx', '<p>3 buses</p>\n');
    git('add', 'src/card.tsx'); git('commit', '-qm', 'one');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses a visible change with no record, and --yes doesn\'t skip it', () => {
    branch('<p>4 buses</p>\n', 'CIV-5297: same card');
    const before = git('rev-parse', 'main');
    const r = merge('b', 'CIV-5297', '--yes');
    expect(r.status, r.stdout + r.stderr).toBe(10);
    expect(r.stdout).toContain('CIV-5297: no check record');
    expect(r.stdout).not.toContain('Ready to Ship');
    expect(git('rev-parse', 'main')).toBe(before);
  });
  it('refuses CIV-5297\'s real report, then merges it with the gap on an open item and keeps it In Progress', () => {
    branch('<p>4 buses</p>\n', 'CIV-5297: same card');
    record(CIV_5297, [noOutcome('Studio has no "›": it has no bus list')]);
    const refused = merge('b', 'CIV-5297');
    expect(refused.status).toBe(10);
    expect(refused.stdout).toContain('no outcome for: Studio has no "›"');
    record(CIV_5297, [{ what: 'Studio has no bus list', outcome: { open: 'CIV-9002' } }]);
    expect(merge('b', 'CIV-5297').stdout).toContain('CIV-9002, which is closed');
    record(CIV_5297, [{ what: 'Studio has no bus list', outcome: { open: 'CIV-9001' } }]);
    const r = merge('b', 'CIV-5297');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/Linear \(CIV-5297\): merged [0-9a-f]{7}, still open: Studio has no bus list \(CIV-9001\)/);
    expect(r.stdout).not.toContain('Ready to Ship');
  });
  it('says Ready to Ship for a complete check, and wants a new one after the branch changes', () => {
    branch('<p>4 buses</p>\n', 'CIV-5469: wording');
    record(CIV_5469, []);
    git('switch', '-q', 'b'); write('src/card.tsx', '<p>5 buses</p>\n'); git('commit', '-qam', 'CIV-5469: more'); git('switch', '-q', 'main');
    expect(merge('b', 'CIV-5469').stdout).toContain('older version of this branch');
    record(CIV_5469, []);
    expect(merge('b', 'CIV-5469').stdout).toMatch(/Linear \(CIV-5469\): Ready to Ship, merged [0-9a-f]{7} \(check passed\)/);
  });
  it('wants a record for every item the branch\'s commits name', () => {
    branch('<p>4 buses</p>\n', 'CIV-5253: grey line');
    record(CIV_5469, []);
    expect(merge('b', 'CIV-5469', '--carries', 'CIV-5253').stdout).toContain('CIV-5253: no check record');
  });
  // CIV-6388: a parity branch replayed on main builds one part of an umbrella item (fix/civ-6368-cursor-rules: "CIV-6368:
  // cursors set once in the shared styles (Muse's ux/cursor-rules, CIV-6090), replayed on main"). The umbrella's quotes cover
  // every part, so its own check could never pass; a "Part of:" line makes it context and the part's own item is checked.
  it('checks the part, not the umbrella its "Part of:" line names', () => {
    branch('<p>4 buses</p>\n', 'CIV-6368: cursors set once in the shared styles (CIV-5469), replayed on main\n\nPart of: CIV-6368');
    record(CIV_5469, []);
    const r = merge('b', 'CIV-5469', '--carries', 'CIV-6368', '--check-only');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).not.toContain('CIV-6368: no check record');
    // CIV-7314: merged as the umbrella, or named after it, only the item it mentions would be asked for.
    const own = 'CIV-6368 is this branch\'s own item, but a commit marks it "Part of:"';
    expect(merge('b', 'CIV-6368', '--check-only')).toMatchObject({ status: 10, stdout: expect.stringContaining(own) });
    git('branch', '-m', 'b', 'fix/civ-6368-cursors');
    expect(merge('fix/civ-6368-cursors', 'CIV-5469', '--carries', 'CIV-6368', '--check-only')).toMatchObject({ status: 10, stdout: expect.stringContaining(own) });
  });
  it('still wants the umbrella\'s own check when no "Part of:" line names it', () => {
    branch('<p>4 buses</p>\n', 'CIV-6368: cursors set once in the shared styles (CIV-5469), replayed on main');
    record(CIV_5469, []);
    expect(merge('b', 'CIV-6368', '--check-only').stdout).toContain('CIV-6368: no check record');
  });
  it('asks for the part\'s own item when a branch names only umbrellas', () => {
    branch('<p>4 buses</p>\n', 'CIV-6368: replayed on main\n\nPart of: CIV-6368');
    const r = merge('b', 'CIV-6368', '--check-only');
    expect(r.status).toBe(10);
    expect(r.stdout).toContain('every item this branch names is marked "Part of:"');
  });
  it('reads every umbrella on a "Part of:" line', () => {
    expect(partOf('CIV-1: a\n\nPart of: CIV-6368, CIV-6048\npart of: CIV-7\nNot part of: CIV-8')).toEqual(['CIV-6368', 'CIV-6048', 'CIV-7']);
    expect(itemsOf('CIV-6368', ['CIV-6368: x (CIV-6090)'], ['CIV-6368'])).toEqual(['CIV-6090']);
  });
  it('counts a finished check of the branch this one is built on, until that item changes again', () => {
    branch('<p>4 buses</p>\n', 'CIV-5297: base');
    record(CIV_5297, []);
    git('switch', '-q', 'b'); write('src/card.tsx', '<p>5 buses</p>\n'); git('commit', '-qam', 'CIV-5469: on top'); git('switch', '-q', 'main');
    record(CIV_5469, []);
    expect(merge('b', 'CIV-5469', '--carries', 'CIV-5297', '--check-only').status).toBe(0);
    git('switch', '-q', 'b'); write('src/card.tsx', '<p>6 buses</p>\n'); git('commit', '-qam', 'CIV-5297: base again'); git('switch', '-q', 'main');
    record(CIV_5469, []);
    expect(merge('b', 'CIV-5469', '--carries', 'CIV-5297', '--check-only').stdout).toMatch(/CIV-5297: .*older version/);
  });
  // CIV-6949: the merge took a record that --status called an older version.
  const ask = (...args: string[]) => spawnSync(resolve('node_modules/.bin/tsx'), [resolve('scripts/ops/ask-check.ts'), ...args], { cwd: repo, encoding: 'utf8', env: { ...ENV, ASK_CHECK_STATES_FILE: join(dir, 'states.json') } });
  const saved = (id: string) => JSON.parse(readFileSync(join(repo, `.git/ask-checks/${id}.json`), 'utf8')) as AskRecord;
  const commitOn = (b: string, f: string, text: string, message: string) => { git('switch', '-q', b); write(f, text); git('add', f); git('commit', '-qm', message); git('switch', '-q', 'main'); };
  it('says the same as --status, for a record that still counts and for one that doesn\'t', () => {
    branch('<p>4 buses</p>\n', 'CIV-5297: base');
    record(CIV_5297, []);
    commitOn('b', 'src/card.tsx', '<p>5 buses</p>\n', 'CIV-5469: on top');
    record(CIV_5469, []);
    git('branch', '-m', 'b', 'ux/civ-5469-top');
    const both = () => [merge('ux/civ-5469-top', 'CIV-5469', '--carries', 'CIV-5297', '--check-only').status === 0, ask('CIV-5297', 'ux/civ-5469-top', '--status').status === 0];
    expect(both()).toEqual([true, true]);
    commitOn('ux/civ-5469-top', 'src/card.tsx', '<p>6 buses</p>\n', 'CIV-5297: base again');
    expect(both()).toEqual([false, false]);
    expect(ask('CIV-5297', 'ux/civ-5469-top', '--status').stdout).toContain('older version');
  });
  it('carries a check when a lower branch or main merged, keeping what was seen, and never when the branch\'s own lines changed', () => {
    git('switch', '-q', '-c', 'low', 'main'); git('switch', '-q', 'main');
    commitOn('low', 'src/low.tsx', '<p>low</p>\n', 'CIV-1: lower');
    git('branch', 'b', 'low');
    commitOn('b', 'src/card.tsx', '<p>4 buses</p>\n', 'CIV-5469: on top');
    record(CIV_5469, [{ what: 'no bus list', outcome: { open: 'CIV-9001' } }]);
    const before = saved('CIV-5469');
    git('merge', '-q', '--no-ff', '-m', 'Merge low', 'low');
    expect(ask('CIV-5469', 'b', '--status').stdout).toContain('older version');
    expect(ask('--carry', 'CIV-5469', 'b')).toMatchObject({ status: 0, stdout: expect.stringContaining('not re-checked') });
    const after = saved('CIV-5469');
    expect(after).toMatchObject({ quotes: before.quotes, steps: before.steps, differences: before.differences, carried: [{ from: before.commit, to: after.commit }] });
    expect(after.patch).not.toBe(before.patch);
    expect(ask('CIV-5469', 'b', '--status').stdout).toMatch(/Carried to [0-9a-f]{7}, not re-checked/);
    write('src/other.tsx', '<p>main</p>\n'); git('add', 'src/other.tsx'); git('commit', '-qm', 'CIV-2: main moves');
    git('switch', '-q', 'b'); git('merge', '-q', '--no-edit', 'main'); git('switch', '-q', 'main');
    expect(ask('--carry', 'CIV-5469', 'b').status).toBe(0);
    expect(saved('CIV-5469')).toMatchObject({ commit: git('rev-parse', 'b'), carried: [{ from: before.commit }, {}] });
    commitOn('b', 'src/card.tsx', '<p>5 buses</p>\n', 'CIV-5469: more');
    const kept = saved('CIV-5469');
    expect(ask('--carry', 'CIV-5469', 'b')).toMatchObject({ status: 1, stdout: expect.stringContaining('own lines changed') });
    expect(saved('CIV-5469')).toEqual(kept);
  });
  it('names the MCP files that changed after the review, at the carry, in --status and at the merge, through a second carry (CIV-7905)', () => {
    branch('<p>4 buses</p>\n', 'CIV-5469: card');
    record(CIV_5469, [{ what: 'no bus list', outcome: { open: 'CIV-9001' } }]);
    expect(ask('CIV-5469', 'b', '--status').stdout).not.toContain('not reviewed');
    commitOn('b', 'mcp/tools.ts', 'export const n = 1;\n', 'CIV-5469: an answer');
    const said = /not reviewed: mcp\/tools\.ts/;
    expect(ask('CIV-5469', 'b', '--status').stdout).toMatch(said);
    expect(ask('--carry', 'CIV-5469', 'b')).toMatchObject({ status: 0, stdout: expect.stringMatching(said) });
    write('mcp/other.ts', 'export {};\n'); git('add', 'mcp/other.ts'); git('commit', '-qm', 'CIV-2: main moves');
    git('switch', '-q', 'b'); git('merge', '-q', '--no-edit', 'main'); git('switch', '-q', 'main');
    const again = ask('--carry', 'CIV-5469', 'b');
    expect(again).toMatchObject({ status: 0, stdout: expect.stringMatching(said) });
    expect(again.stdout).not.toContain('mcp/other.ts');
    const r = merge('b', 'CIV-5469');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(said);
  });
  // CIV-7310: starting a check again wiped a finished one, and one was started on a branch with nothing on it.
  const start = (...args: string[]) => {
    write('.git/item.json', JSON.stringify(CIV_5469));
    return spawnSync(resolve('node_modules/.bin/tsx'), [resolve('scripts/ops/ask-check.ts'), ...args], { cwd: repo, encoding: 'utf8', env: { ...ENV, ASK_CHECK_ITEM_FILE: join(repo, '.git/item.json') } });
  };
  it('never starts over a record with answers in it, unless told to replace it', () => {
    branch('<p>4 buses</p>\n', 'CIV-5469: card');
    expect(start('CIV-5469', 'b').status).toBe(0);
    const blank = saved('CIV-5469');
    expect(start('CIV-5469', 'b').status, 'a blank record can be started again').toBe(0);
    const { quotes, steps } = blank;
    const answers: Array<Partial<AskRecord>> = [
      { quotes: quotes.map((q, i) => i ? q : { ...q, result: 'FAIL' as const }) },
      { steps: steps.map((s, i) => i ? s : { ...s, saw: 'side by side' }) },
      { differences: [noOutcome('no bus list')] },
      { noDifferences: true },
    ];
    for (const a of answers) {
      const filled = { ...blank, ...a };
      write('.git/ask-checks/CIV-5469.json', JSON.stringify(filled));
      expect(start('CIV-5469', 'b')).toMatchObject({ status: 1, stderr: expect.stringContaining('already has answers in it') });
      expect(saved('CIV-5469')).toEqual(filled);
    }
    expect(ask('CIV-5469', 'b', '--status').stdout).not.toContain('already has answers');
    expect(start('CIV-5469', 'b', '--replace').status).toBe(0);
    expect(saved('CIV-5469')).toMatchObject({ quotes, steps, differences: [], noDifferences: false });
  });
  it('never starts a check of a branch with nothing on it that main lacks, even to replace one', () => {
    git('branch', 'b', 'main');
    for (const more of [[], ['--replace']]) expect(start('CIV-5469', 'b', ...more)).toMatchObject({ status: 1, stderr: expect.stringContaining('no commits that main lacks') });
    expect(() => saved('CIV-5469')).toThrow();
    write('src/card.tsx', '<p>4 buses</p>\n'); git('commit', '-qam', 'CIV-5469: card');
    expect(start('CIV-5469', '--merged').status, 'an item already on main is still checked there').toBe(0);
    expect(saved('CIV-5469').patch).toBe(MERGED);
  });
  it('warns about a branch that can change figures, and still merges it', () => {
    git('switch', '-q', '-c', 'b', 'main'); write('pipeline/a.ts', 'one\n'); git('add', 'pipeline/a.ts'); git('commit', '-qm', 'CIV-1: rule'); git('switch', '-q', 'main');
    const r = merge('b', 'CIV-1');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stderr).toContain('b (CIV-1): figures may change: needs a data read (pipeline/a.ts)');
    expect(r.stdout).toMatch(/Ready to Ship, merged [0-9a-f]{7} \(nothing in it shows on the site; figures may change: needs a data read\)/);
  });
  it('reads back the check of an item that is already merged, however main moves on', () => {
    const status = () => spawnSync(resolve('node_modules/.bin/tsx'), [resolve('scripts/ops/ask-check.ts'), 'CIV-5297', '--status'], { cwd: repo, encoding: 'utf8', env: { ...ENV, ASK_CHECK_STATES_FILE: join(dir, 'states.json') } });
    const save = (differences: Difference[]) => write('.git/ask-checks/CIV-5297.json', JSON.stringify({ ...passed(CIV_5297, differences), branch: 'main', patch: MERGED, commit: git('rev-parse', 'main') }));
    save([]);
    expect(status().stderr).toContain('no commit on main names CIV-5297');
    write('src/card.tsx', '<p>4 buses</p>\n'); git('commit', '-qam', 'CIV-5297: same card');
    save([noOutcome('no bus list')]);
    expect(status()).toMatchObject({ status: 1, stdout: expect.stringContaining('no outcome for: no bus list') });
    save([{ what: 'no bus list', outcome: { open: 'CIV-9001' } }]);
    write('src/card.tsx', '<p>5 buses</p>\n'); git('commit', '-qam', 'CIV-2: later');
    expect(status()).toMatchObject({ status: 0, stdout: expect.stringContaining('still open: no bus list (CIV-9001). Keep it In Progress.') });
    save([]);
    expect(status().stdout).toContain('CIV-5297: the check is complete.');
  });
  it('wants a check when a later commit changes a site file without its own "Visible: no" (CIV-6826)', () => {
    branch('const n = 3;\n<p>3 buses</p>\n', 'CIV-1: share a list\n\nVisible: no - memory only');
    expect(merge('b', 'CIV-1', '--check-only').status).toBe(0);
    git('switch', '-q', 'b'); write('src/card.tsx', 'const n = 4;\n<p>3 buses</p>\n'); git('commit', '-qam', 'CIV-1: another count'); git('switch', '-q', 'main');
    const r = merge('b', 'CIV-1', '--check-only');
    expect(r.status).toBe(10);
    expect(r.stdout).toContain('CIV-1: no check record');
    expect(r.stdout).toMatch(/Missing on [0-9a-f]{7}/);
  });
  // CIV-6826: CIV-6725 changed only the MCP, but merged main after main had taken its first part: two merge bases.
  it('never reads main\'s own change as the branch\'s when the two have merged into each other', () => {
    // Of two merge bases git reads the newer one, so the commits get set times: by the clock it depended on whether they fell in one second.
    const start = Date.now(); let minute = 0;
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: { ...ENV, GIT_COMMITTER_DATE: new Date(start + minute * 60_000).toISOString() }, encoding: 'utf8' }).trim();
    const on = (b: string, f: string, text: string, msg: string) => { git('switch', '-q', b); write(f, text); git('add', f); git('commit', '-qm', msg); };
    git('switch', '-q', '-c', 'b', 'main');
    minute = 2; on('b', 'mcp/a.ts', 'one\n', 'CIV-1: first part'); const first = git('rev-parse', 'HEAD');
    minute = 1; on('main', 'src/card.tsx', '<p>9 buses</p>\n', 'CIV-2: main\'s own words'); const mains = git('rev-parse', 'HEAD');
    minute = 3; git('switch', '-q', 'b'); git('merge', '-q', '--no-edit', mains);
    git('switch', '-q', 'main'); git('merge', '-q', '--no-ff', '--no-edit', first);
    on('b', 'mcp/a.ts', 'two\n', 'CIV-1: second part'); git('switch', '-q', 'main');
    expect(git('merge-base', '--all', 'main', 'b').split('\n')).toHaveLength(2);
    expect(git('diff', '--name-only', 'main...b')).toContain('src/card.tsx');
    const r = merge('b', 'CIV-1', '--check-only');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    // Its own change to a site file is still seen, and the commit is named.
    on('b', 'src/other.tsx', 'const n = 1;\n', 'CIV-1: third part'); const third = git('rev-parse', '--short', 'HEAD'); git('switch', '-q', 'main');
    const seen = merge('b', 'CIV-1', '--check-only');
    expect(seen.status).toBe(10);
    expect(seen.stdout).toContain(`Missing on ${third}.`);
  });
  it('names the merge when only a merge changed a site file', () => {
    git('switch', '-q', '-c', 'b', 'main'); write('mcp/a.ts', 'one\n'); git('add', 'mcp/a.ts'); git('commit', '-qm', 'CIV-1: a part');
    git('switch', '-q', 'main'); write('mcp/b.ts', 'x\n'); git('add', 'mcp/b.ts'); git('commit', '-qm', 'CIV-2: main moves');
    git('switch', '-q', 'b'); git('merge', '-q', '--no-ff', '--no-commit', 'main'); write('src/other.tsx', 'const n = 1;\n'); git('add', 'src/other.tsx'); git('commit', '-qm', 'Merge main into b');
    const sha = git('rev-parse', '--short', 'HEAD'); git('switch', '-q', 'main');
    const r = merge('b', 'CIV-1', '--check-only');
    expect(r.status).toBe(10);
    expect(r.stdout).toContain(`Missing on ${sha}.`);
  });
  it('lets a refactor through without a record, but not one whose words changed', () => {
    branch('<p>4 buses</p>\n', 'CIV-1: tidy\n\nVisible: no - moves code only');
    const r = merge('b', 'CIV-1');
    expect(r.status).toBe(10);
    expect(r.stdout).toContain('says nothing visible changed, but these did');
    git('branch', '-qD', 'b');
    branch('const n = 3;\n<p>3 buses</p>\n', 'CIV-1: tidy\n\nVisible: no - moves code only');
    expect(merge('b', 'CIV-1').stdout).toMatch(/Ready to Ship, merged [0-9a-f]{7} \(nothing visible changed: moves code only\)/);
  });
});
