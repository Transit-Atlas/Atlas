import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sourceText, type AskRecord } from '../ops/askCheck';
import { addedSince, listOnlyShown, shapesOf, type ShortRecord } from '../ops/askCheckShort';

// CIV-7314: after a full review passed, a review of only the difference counts, for wording, a named list or a fix it asked for.
describe('what a change is made of', () => {
  const kinds = (before: string, after: string, path = 'src/a.tsx', asked: string[] = []) => {
    const r = shapesOf(path, before, after, { listShown: n => !asked.includes(n), textUsed: (was, now) => asked.includes(was) || asked.includes(now) });
    return r.refused.length ? 'full review' : [...r.shapes].join();
  };
  it('takes words, a named list and plain markup', () => {
    expect(kinds('const a = <p>Every bus</p>;', 'const a = <p>Each bus</p>;')).toBe('wording');
    expect(kinds('const a = <p title="Buses here">{n} buses</p>;', 'const a = <p title="Buses at this stop">{n} trips</p>;')).toBe('wording');
    expect(kinds('const note = (n: number) => `Only ${n} buses run`;', 'const note = (n: number) => `Just ${n} buses run`;', 'shared/noticeCopy.ts')).toBe('wording');
    expect(kinds("const CITIES = ['Halifax'];", "const CITIES = ['Halifax', 'Regina'];")).toBe('named list');
    expect(kinds('const a = <div><p>Bus</p></div>;', 'const a = <div><p>Bus</p><p className="mt-2">Trips are counted once</p></div>;')).toBe('fix');
    expect(kinds("const a = { note: 'Only the buses that run' };", "const a = { note: 'Just the buses that run' };")).toBe('wording');
    expect(kinds('const a = <p className="mt-2 text-red-500">Bus</p>;', 'const a = <p className="mt-4 text-red-500">Bus</p>;')).toBe('fix');
  });
  it('sends anything that could change a figure, colour or filter to a full review', () => {
    const full = (before: string, after: string, path?: string, asked?: string[]) => expect(kinds(before, after, path, asked), after).toBe('full review');
    full('const n = trips / hours;', 'const n = trips * hours;');
    full('const n = 60 / trips;', 'const n = 30 / trips;');
    full('const a = <p>{median}</p>;', 'const a = <p>{mean}</p>;');
    full('const a = !late;', 'const a = -late;');
    full('const a = <p>Every 10 minutes</p>;', 'const a = <p>Every 15 minutes</p>;');
    full("const on = period === 'AM peak';", "const on = period === 'PM peak';");
    full("const a = pick('AM peak');", "const a = pick('PM peak');");
    full('const a = <Card period="AM peak" />;', 'const a = <Card period="PM peak" />;');
    full('const a = <p className="text-red-500">Bus</p>;', 'const a = <p className="text-green-500">Bus</p>;');
    full("const line = { color: 'dark red' };", "const line = { color: 'dark green' };");
    full("const HIDDEN = ['a'];", "const HIDDEN = ['a', 'b'];", 'src/a.ts', ['HIDDEN']);
    full("const on = ['a'].includes(x);", "const on = ['a', 'b'].includes(x);");
    full("import { a } from './a';", "import { a } from './b';");
    full('const a = <div>{late && <p>Late</p>}</div>;', 'const a = <div><p>Late</p></div>;');
    full('a { color: red }', 'a { color: green }', 'src/a.css');
    full("const s = 'Buses here';", "const s = 'Buses there';", 'pipeline/a.ts');
    // A period, day or mode picks which figures show, whatever the name it is under.
    full("const a = { period: 'AM peak' };", "const a = { period: 'PM peak' };");
    full("const DEFAULT_PERIOD = 'AM peak';", "const DEFAULT_PERIOD = 'PM peak';");
    full("const pick = () => { return 'AM peak'; };", "const pick = () => { return 'PM peak'; };");
    full("const pick = () => 'AM peak';", "const pick = () => 'PM peak';");
    full("const shown = 'AM peak';", "const shown = 'PM peak';");
    full('const a = <Card title="AM peak" />;', 'const a = <Card title="PM peak" />;');
    full("const a = { serviceDay: 'The usual weekday in fall' };", "const a = { serviceDay: 'The usual weekday in summer' };");
    full("const a = { note: 'Only the buses that run' };", "const a = { note: 'Just the buses that run' };", 'src/a.ts', ['Only the buses that run']);
    full("const CITIES = ['Top 5 cities'];", "const CITIES = ['Top 6 cities'];");
    // A component can show or work out anything, and what is taken out may be something he asked for.
    full('const a = <div><p>Bus</p></div>;', 'const a = <div><ServiceStats /><p>Bus</p></div>;');
    full('const a = <div><p>Bus</p></div>;', 'const a = <div><p>Bus</p><p><ServiceStats /></p></div>;');
    full('const a = <div><p>Bus</p><p>Trips are counted once</p></div>;', 'const a = <div><p>Bus</p></div>;');
    full("import { a } from './a';", "import { a } from './a';\nimport { b } from './b';");
  });
  it('takes a named list only when all code that names it just puts it on screen', () => {
    const shown = (...uses: string[]) => listOnlyShown('LIST', ["export const LIST = ['am', 'pm'] as const;", ...uses].map((text, i) => ({ path: `src/${i}.tsx`, text })));
    const on = "import { LIST } from './0';\nexport const A = () => <ul>{LIST.map(x => <li key={x}>{x}</li>)}</ul>;";
    expect(shown(on)).toBe(true);
    expect(shown("export const A = () => <p>{LIST.join(', ')}</p>;")).toBe(true);
    expect(shown(), 'nothing shows it').toBe(false);
    for (const use of ['for (const k of LIST) add(k);', 'export const INCLUDE = LIST;', 'const f = (on = LIST) => on;', 'const s = new Set(LIST);', 'const o = LIST.includes(x);', 'type T = (typeof LIST)[number];',
      "import { LIST as other } from './0';", 'const o = [...LIST];', 'const o = { LIST };', 'const n = LIST.length;', 'const a = <ul>{LIST.map(x => <li key={x}>{stats[x]}</li>)}</ul>;', 'const a = <ul>{LIST.map(row)}</ul>;', "const LIST = ['x'];"]) expect(shown(on, use), use).toBe(false);
  });
  it('says what the item has gained since, and stops where that may be his words', () => {
    const item = (...bodies: string[]) => ({ id: 'CIV-1', title: 'Card', description: 'Say it. Pick 1', comments: bodies.map((body, i) => ({ body, createdAt: `2026-12-0${i + 1}T00:00:00.000Z` })) });
    const had = sourceText(item('one'));
    expect(addedSince(had, item('one'))).toEqual({ comments: [] });
    expect(addedSince(had, item('one', 'built', '1')), 'a bare "1" is not lost among the older text').toEqual({ comments: ['built', '1'] });
    expect(addedSince(had, item('one', 'Ryan: "make it red"'))).toMatchObject({ refused: expect.stringContaining('make it red') });
    expect(addedSince(had, { ...item('one'), description: 'Say it in red' })).toMatchObject({ refused: expect.stringContaining('has changed') });
    expect(addedSince(had, item('one, edited'))).toMatchObject({ refused: expect.stringContaining('has changed') });
  });
});

describe('the two records', { timeout: 120_000 }, () => {
  let dir: string, repo: string;
  const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
  const write = (f: string, text: string) => { mkdirSync(join(repo, f, '..'), { recursive: true }); writeFileSync(join(repo, f), text); };
  const run = (script: string, ...args: string[]) => spawnSync(resolve('node_modules/.bin/tsx'), [resolve('scripts/ops', script), ...args], {
    cwd: repo, encoding: 'utf8', env: { ...ENV, ASK_CHECK_ITEM_FILE: join(dir, 'item.json'), ASK_CHECK_STATES_FILE: join(dir, 'states.json') },
  });
  const ask = (...args: string[]) => run('ask-check.ts', 'CIV-1', 'b', ...args);
  const gate = () => run('ask-check-gate.ts', 'b', 'CIV-1');
  const FIRST = '.git/ask-checks/CIV-1.json', SECOND = '.git/ask-checks/CIV-1.diff.json';
  const read = <T,>(f: string) => JSON.parse(readFileSync(join(repo, f), 'utf8')) as T;
  const list = (columns: string, cities: string) => `export const COLUMNS = [${columns}] as const;\nexport const sum = (s: Record<string, number>) => { let n = 0; for (const k of COLUMNS) n += s[k]; return n; };\nconst CITIES = [${cities}];\nexport const Cities = () => <p>{CITIES.join(', ')}</p>;\n`;
  const commitList = (columns: string, cities: string) => { git('switch', '-q', 'b'); write('src/list.tsx', list(columns, cities)); git('commit', '-qam', 'CIV-1: list'); git('switch', '-q', 'main'); };
  const itemNow = (...bodies: string[]) => writeFileSync(join(dir, 'item.json'), JSON.stringify({ id: 'CIV-1', title: 'Card', description: 'Ryan: "say how many buses run"', comments: bodies.map((body, i) => ({ body, createdAt: `2026-12-0${i + 1}T00:00:00.000Z` })) }));
  const card = (words: string, sum = 'trips / hours') => `export const n = (trips: number, hours: number) => ${sum};\nexport const Card = () => (\n  <p>${words}</p>\n);\n`;
  const commit = (text: string) => { git('switch', '-q', 'b'); write('src/card.tsx', text); git('commit', '-qam', 'CIV-1: card'); git('switch', '-q', 'main'); };
  /** The full review, passed, with one difference left open on another item. */
  const passFirst = (...how: string[]) => {
    expect(ask(...how).status).toBe(0);
    const r = read<AskRecord>(FIRST);
    write(FIRST, JSON.stringify({ ...r, quotes: r.quotes.map(q => ({ ...q, result: 'PASS', saw: 'seen' })), steps: r.steps.map(s => ({ ...s, saw: 'done' })), differences: [{ what: 'says bus, not buses', outcome: { open: 'CIV-9001' } }] }));
  };
  const fillSecond = (more: Partial<ShortRecord> = {}) => {
    const r = read<ShortRecord>(SECOND);
    write(SECOND, JSON.stringify({ ...r, kind: 'wording', sameWorkings: true, reaches: r.reaches.map(x => ({ ...x, saw: 'the new words' })), result: 'PASS', saw: 'the new words', noDifferences: true, ...more }));
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ask-short-')); repo = join(dir, 'repo');
    mkdirSync(repo);
    itemNow();
    writeFileSync(join(dir, 'states.json'), JSON.stringify({ 'CIV-9001': true }));
    git('init', '-q', '-b', 'main');
    write('src/card.tsx', card('Old words')); write('src/page.tsx', "import { Card } from './card';\nexport const Page = Card;\n"); write('src/other.tsx', 'export const o = 1;\n'); write('src/list.tsx', list("'am', 'overnight'", "'Halifax'"));
    git('add', 'src'); git('commit', '-qm', 'one'); git('branch', 'b');
    commit(card('Some bus run'));
    passFirst();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('accepts new words with both records kept, and names every line and the files it reaches', () => {
    const first = readFileSync(join(repo, FIRST), 'utf8');
    commit(card('Some buses run'));
    expect(gate().stdout).toContain('older version');
    expect(ask('--diff').status).toBe(0);
    expect(readFileSync(join(repo, FIRST), 'utf8')).toBe(first);
    expect(read<ShortRecord>(SECOND)).toMatchObject({ lines: ['src/card.tsx: -  <p>Some bus run</p>', 'src/card.tsx: +  <p>Some buses run</p>'], reaches: [{ file: 'src/card.tsx' }, { file: 'src/page.tsx' }] });
    expect(gate().stdout).toContain("isn't finished");
    fillSecond();
    expect(gate()).toMatchObject({ status: 0, stdout: expect.stringContaining('CIV-1|open|says bus, not buses (CIV-9001)') });
    expect(ask('--status')).toMatchObject({ status: 0, stdout: expect.stringContaining('Second review, of only what changed') });
    expect(ask('--diff').stderr, 'a filled second record is kept too').toContain('already has answers in it');
    // main moving on, or merged in, isn't a change to the branch's own lines.
    write('src/other.tsx', 'export const o = 2;\n'); git('commit', '-qam', 'CIV-2: later');
    expect(gate().status).toBe(0);
    git('switch', '-q', 'b'); git('merge', '-q', '--no-edit', 'main'); git('switch', '-q', 'main');
    expect(gate().status).toBe(0);
  });
  it('refuses a planted change to how a figure is worked out, before and after the second review', () => {
    commit(card('Some buses run', 'trips * hours'));
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining('needs a full review') });
    expect(() => read(SECOND)).toThrow();
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    fillSecond();
    expect(gate().status).toBe(0);
    commit(card('Some buses run', 'trips * hours'));
    expect(gate()).toMatchObject({ status: 1, stdout: expect.stringContaining('trips * hours: a full review is needed') });
  });
  it('refuses a figure rule changed outside the site files', () => {
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    fillSecond();
    git('switch', '-q', 'b'); write('pipeline/a.ts', 'export const a = 1;\n'); git('add', 'pipeline'); git('commit', '-qm', 'CIV-1: rule'); git('switch', '-q', 'main');
    expect(gate()).toMatchObject({ status: 1, stdout: expect.stringContaining('pipeline/a.ts can change how a figure') });
  });
  it('refuses a line changed after the second review', () => {
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    fillSecond();
    commit(card('Many buses run'));
    expect(gate()).toMatchObject({ status: 1, stdout: expect.stringContaining('lines changed after the second review') });
    expect(ask('--status').status).toBe(1);
  });
  it('wants the first review passed, and unchanged since', () => {
    const first = read<AskRecord>(FIRST);
    commit(card('Some buses run'));
    write(FIRST, JSON.stringify({ ...first, quotes: first.quotes.map(q => ({ ...q, result: 'FAIL' })) }));
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("the first review didn't pass") });
    write(FIRST, JSON.stringify(first));
    expect(ask('--diff').status).toBe(0);
    fillSecond();
    write(FIRST, JSON.stringify({ ...first, title: 'Another' }));
    expect(gate().stdout).toContain('the first record changed');
  });
  it('wants the reviewer to answer for the kind, the workings, what is reached and what differs', () => {
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    // Each case starts from the record as ask-check wrote it, so nothing one case leaves out is missing in the next.
    const blank = readFileSync(join(repo, SECOND), 'utf8');
    const fill = (more: Partial<ShortRecord>) => { write(SECOND, blank); fillSecond(more); };
    const lacks = (more: Partial<ShortRecord>, why: string) => { fill(more); expect(gate(), why).toMatchObject({ status: 1, stdout: expect.stringContaining(why) }); };
    lacks({ kind: null }, "doesn't say what kind");
    lacks({ kind: 'fix', fixes: 'something else' }, "isn't a difference the first review found");
    lacks({ sameWorkings: false }, 'a full review is needed');
    lacks({ reaches: [{ file: 'src/card.tsx', saw: 'words' }] }, 'src/page.tsx');
    lacks({ result: 'FAIL' }, 'the second review failed');
    lacks({ noDifferences: false, differences: [{ what: 'cut off', outcome: null }] }, 'no outcome for: cut off');
    fill({ kind: 'fix', fixes: 'says bus, not buses' });
    expect(gate().status).toBe(0);
  });
  it('never counts once the reviewer asks for a full review, and a full one then settles it', () => {
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    fillSecond({ fullReview: 'the card moved' });
    expect(gate()).toMatchObject({ status: 1, stdout: expect.stringContaining('asked for a full review: the card moved') });
    expect(ask('--diff', '--replace')).toMatchObject({ status: 1, stderr: expect.stringContaining('asked for a full review') });
    write(FIRST, JSON.stringify({ ...read<AskRecord>(FIRST), noDifferences: false }));
    expect(ask('--replace').status).toBe(0);
    expect(gate().stdout).toContain('not judged');
    expect(gate().stdout).not.toContain('asked for a full review');
  });
  it('takes a list that is only shown, and refuses one that code loops over', () => {
    commitList("'am'", "'Halifax'");
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining('is a list that code may read') });
    commitList("'am', 'overnight'", "'Halifax', 'Regina'");
    expect(ask('--diff').status).toBe(0);
    fillSecond({ kind: 'named list' });
    expect(gate().status).toBe(0);
  });
  it('reads the item again: his new words need a full review, and other new comments go in the brief', () => {
    commit(card('Some buses run'));
    itemNow('Ryan: "make it red"');
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("may hold Ryan's words") });
    expect(() => read(SECOND)).toThrow();
    rmSync(join(dir, 'item.json'));
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("couldn't be read from Linear") });
    itemNow('Built it, two files.');
    expect(ask('--diff').status).toBe(0);
    expect(readFileSync(join(repo, '.git/ask-checks/CIV-1.diff.md'), 'utf8')).toContain('> Built it, two files.');
  });
  it('never wipes a second review that failed or found something, until a new full review is started', () => {
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    const blank = readFileSync(join(repo, SECOND), 'utf8');
    for (const [more, why] of [[{ result: 'FAIL', saw: 'cut off on phones' }, 'cut off on phones'], [{ noDifferences: false, differences: [{ what: 'too small', outcome: null }] }, 'too small']] as Array<[Partial<ShortRecord>, string]>) {
      write(SECOND, blank);
      fillSecond(more);
      const kept = readFileSync(join(repo, SECOND), 'utf8');
      expect(ask('--diff', '--replace')).toMatchObject({ status: 1, stderr: expect.stringContaining(why) });
      expect(readFileSync(join(repo, SECOND), 'utf8')).toBe(kept);
    }
    // An outcome written on the first record since doesn't open a way round it.
    write(FIRST, JSON.stringify({ ...read<AskRecord>(FIRST), title: 'Another' }));
    expect(ask('--diff', '--replace')).toMatchObject({ status: 1, stderr: expect.stringContaining('too small') });
    // A new full review that passed settles it, and a later short one can start.
    passFirst('--replace');
    commit(card('Many buses run'));
    expect(ask('--diff').status).toBe(0);
  });
});
