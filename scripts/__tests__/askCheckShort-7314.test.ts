import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AskRecord } from '../ops/askCheck';
import { listOnlyShown, shapesOf, type ShortRecord } from '../ops/askCheckShort';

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
    expect(kinds("const note = 'Every bus is counted once';", "const note = 'Each bus is counted once';")).toBe('wording');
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
  // Admin2's four, each called wording before.
  it('sends swapped answers, text code may read, and an amount in words to a full review', () => {
    const full = (before: string, after: string) => expect(kinds(before, after), after).toBe('full review');
    full("const a = <p>{n ? 'Runs on Sunday' : 'No trips on Sunday'}</p>;", "const a = <p>{n ? 'No trips on Sunday' : 'Runs on Sunday'}</p>;");
    full('const a = <Period>Midday</Period>;', 'const a = <Period>Evening</Period>;');
    full("const a = <Period>{'Midday'}</Period>;", "const a = <Period>{'Evening'}</Period>;");
    full('const a = <Period><>Midday</></Period>;', 'const a = <Period><>Evening</></Period>;');
    full('const a = <option>Weekday</option>;', 'const a = <option>Saturday</option>;');
    full('const a = <style>{`.bad { margin: auto }`}</style>;', 'const a = <style>{`.bad { display: none }`}</style>;');
    full('const a = <p>Every ten minutes</p>;', 'const a = <p>Every five minutes</p>;');
    full('const a = <p>{n} min</p>;', 'const a = <p>{n} hours</p>;');
    full('const a = <div><p>Bus</p></div>;', 'const a = <div><p>Bus</p><p>Every ten minutes</p></div>;');
    expect(kinds('const a = <p>{n} min</p>;', 'const a = <p>{n} minutes</p>;')).toBe('wording');
    expect(kinds('const a = <Note>Only the buses that run</Note>;', 'const a = <Note>Just the buses that run</Note>;')).toBe('wording');
  });
  // CIV-7801: the same digits, but another fact. Each of these passed as wording before.
  it('sends a changed time, number word, day or limit to a full review', () => {
    const full = (before: string, after: string) => expect(kinds(`const a = <p>${before}</p>;`, `const a = <p>${after}</p>;`), `${before} -> ${after}`).toBe('full review');
    full('Runs until 10 PM', 'Runs until 10 AM');
    full('Runs until 10PM', 'Runs until 10AM');
    full('Runs until 10 p.m.', 'Runs until 10 a.m.');
    full('Every thirteen minutes', 'Every nineteen minutes');
    full('Every 10min', 'Every 10hr');
    full('A wait of 30s', 'A wait of 30m');
    full('Some buses run late', 'All buses run late');
    full('Ends at noon', 'Ends at midnight');
    full('Trips on Saturday', 'Trips on Sunday');
    full('Counted in October', 'Counted in November');
    full('Under 10 minutes', 'Over 10 minutes');
    full('Buses before 9', 'Buses after 9');
    full('Trips are counted', 'Trips are not counted');
    full('Trips don’t stop here', 'Trips do stop here');
    full('Northbound buses', 'Southbound buses');
    full('A wait of 1.5 hours', 'A wait of 1:5 hours');
    // Put in as new text, a time is a new fact too.
    expect(kinds('const a = <div><p>Bus</p></div>;', 'const a = <div><p>Bus</p><p>Runs until midnight</p></div>;')).toBe('full review');
    // The same facts in other words are still wording.
    const wording = (before: string, after: string) => expect(kinds(`const a = <p>${before}</p>;`, `const a = <p>${after}</p>;`), `${before} -> ${after}`).toBe('wording');
    wording('Buses run until 10 PM', 'Service runs until 10 p.m.');
    wording('Every 10 min on weekdays', 'A bus each 10 minutes, weekdays');
    wording('The route’s buses run', 'The route has its buses run');
    wording('Often seen in Boston', 'Often found in Boston');
  });
  it('sends anything that can hide or remove something on screen to a full review', () => {
    const full = (before: string, after: string) => expect(kinds(before, after), after).toBe('full review');
    const classes = (before: string, after: string) => full(`const a = <span className="${before}">Search</span>;`, `const a = <span className="${after}">Search</span>;`);
    // The first is the desktop search placeholder in AppHeaderBar.
    for (const [before, after] of [['hidden sm:inline', 'hidden'], ['w-4', 'w-0'], ['max-h-6', 'max-h-0'], ['size-4', 'size-0'], ['mt-2', '-mt-96'], ['h-6 w-6 p-1', 'h-6 w-6 p-6'], ['mt-2', 'mt-4'], ['flex', 'flex truncate']]) classes(before, after);
    full("const box = 'block relative flex grow';", "const box = 'hidden relative flex grow';");
    full('const a = <input placeholder="Search" />;', 'const a = <input placeholder="" />;');
    full("const a = <p>{late ? 'Late' : 'On time'}</p>;", "const a = <p>{late ? '' : 'On time'}</p>;");
    full('const a = <p>{`Only ${n} buses`}</p>;', 'const a = <p>{`${n} buses`}</p>;');
    full("const CITIES = ['Halifax', 'Regina'];", "const CITIES = ['Halifax'];");
    full("const CITIES = ['Halifax'];", "const CITIES = ['Regina'];");
    full('const a = <div><p>Bus</p></div>;', 'const a = <div><p>Bus</p><p className="absolute">Trips are counted once</p></div>;');
    full('const a = <div><p>Bus</p></div>;', 'const a = <div><p>Bus</p><p className="h-screen">Trips are counted once</p></div>;');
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
  it('counts a list as only shown in plain elements, never through a component', () => {
    const shown = (use: string) => listOnlyShown('LIST', [{ path: 'src/a.tsx', text: `const LIST = ['am', 'pm'];\nexport const A = () => ${use};` }]);
    for (const use of ['<ul className="mt-2">{LIST.map(x => <li key={x} className="mt-2">{x}</li>)}</ul>', '<ul>{LIST.map(x => (<li key={x}><b>{x}</b> service</li>))}</ul>', "<Card><p>{LIST.join(', ')}</p></Card>", "<p title={LIST.join(', ')}>Bus</p>"]) expect(shown(use), use).toBe(true);
    for (const use of ['<ul>{LIST.map(x => <Stats key={x}>{x}</Stats>)}</ul>', '<ul>{LIST.map(x => <Column key={x}>{x}</Column>)}</ul>', '<ul>{LIST.map(x => <Stats key={x} />)}</ul>', '<ul>{LIST.map(x => <li key={x}>{x}<Stats /></li>)}</ul>',
      '<ul>{LIST.map(x => <li key={x}><Stats>{x}</Stats></li>)}</ul>', "<Stats>{LIST.join(', ')}</Stats>", '<Stats>{LIST.map(x => <li key={x}>{x}</li>)}</Stats>', "<Stats><>{LIST.join(', ')}</></Stats>", "<Stats title={LIST.join(', ')} />",
      '<ul>{LIST.map(x => <li key={x}>{x}{total += 1}</li>)}</ul>', '<ul>{LIST.map((x, i) => <li key={x}>{i}</li>)}</ul>']) expect(shown(use), use).toBe(false);
  });
});

describe('the two records', { timeout: 120_000 }, () => {
  let dir: string, repo: string;
  const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
  const write = (f: string, text: string) => { mkdirSync(join(repo, f, '..'), { recursive: true }); writeFileSync(join(repo, f), text); };
  const runEnv = () => ({ ...ENV, ASK_CHECK_ITEM_FILE: join(dir, 'item.json'), ASK_CHECK_STATES_FILE: join(dir, 'states.json') });
  const run = (script: string, ...args: string[]) => spawnSync(resolve('node_modules/.bin/tsx'), [resolve('scripts/ops', script), ...args], {
    cwd: repo, encoding: 'utf8', env: runEnv(),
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
  it('refuses a record of another item, one with his words taken off, and answers through a linked folder', () => {
    const first = read<AskRecord>(FIRST);
    expect(gate().status).toBe(0);
    write(FIRST, JSON.stringify({ ...first, item: 'CIV-2' }));
    expect(gate()).toMatchObject({ status: 1, stdout: expect.stringContaining('is of CIV-2') });
    write(FIRST, JSON.stringify({ ...first, quotes: [] }));
    expect(gate()).toMatchObject({ status: 1, stdout: expect.stringContaining('his words are missing from the check: "say how many buses run"') });
    symlinkSync(resolve('scripts'), join(dir, 'linked'));
    const linked = spawnSync(resolve('node_modules/.bin/tsx'), [join(dir, 'linked/ops/ask-check-gate.ts'), 'b', 'CIV-1'], { cwd: repo, encoding: 'utf8', env: ENV });
    expect(linked).toMatchObject({ status: 1, stdout: expect.stringContaining('his words are missing') });
  });
  it('refuses a line changed after the second review', () => {
    commit(card('Some buses run'));
    expect(ask('--diff').status).toBe(0);
    fillSecond();
    commit(card('Some buses now run'));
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
  it('reads the item again: any new comment or changed text needs a full review, whoever it seems to be from', () => {
    commit(card('Some buses run'));
    for (const said of ['Ryan: "make it red"', 'make it red', 'He said make it red', '1', 'Built it, two files.']) {
      itemNow(said);
      expect(ask('--diff'), said).toMatchObject({ status: 1, stderr: expect.stringContaining("may hold new words of Ryan's") });
      expect(() => read(SECOND), said).toThrow();
    }
    rmSync(join(dir, 'item.json'));
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("couldn't be read from Linear") });
    writeFileSync(join(dir, 'item.json'), JSON.stringify({ id: 'CIV-1', title: 'Card', description: 'Ryan: "say how many buses run in red"', comments: [] }));
    expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("may hold new words of Ryan's") });
    itemNow();
    expect(ask('--diff').status).toBe(0);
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
    // The full review's brief names what the short one found.
    expect(readFileSync(join(repo, FIRST.replace(/\.json$/, '.md')), 'utf8')).toContain('- too small');
    commit(card('Some buses now run'));
    expect(ask('--diff').status).toBe(0);
  });

  // CIV-7734: a clash in the page listing agency exceptions cost CIV-7670 a second full review, and 11 outcomes with it.
  describe('after a clash with main', () => {
    /** A page a script builds from two source files, on main and on the branch, as docs/data/AGENCY_EXCEPTIONS.md is. */
    const build = 'cat src/data/*.txt > docs/list.md';
    const both = (files: Record<string, string>, message: string) => { for (const [f, text] of Object.entries(files)) write(f, text); git('add', '.'); git('commit', '-qm', message); };
    const clash = () => { try { git('merge', '--no-edit', 'main'); throw new Error('no clash'); } catch (e) { if ((e as Error).message === 'no clash') throw e; } };
    beforeEach(() => {
      both({ 'scripts/ops/regenerate-generated.sh': `[ "$1" = --list ] && { echo docs/list.md; exit 0; }\n${build}\n`, 'src/data/m.txt': 'm\n', 'docs/list.md': 'm\n', 'src/clash.tsx': 'export const c = 1;\n' }, 'CIV-2: list');
      git('switch', '-q', 'b'); git('merge', '-q', '--no-edit', 'main'); both({ 'src/data/z.txt': 'z\n', 'docs/list.md': 'm\nz\n' }, 'CIV-1: z'); git('switch', '-q', 'main');
      passFirst('--replace');
      both({ 'src/data/n.txt': 'n\n', 'docs/list.md': 'm\nn\n' }, 'CIV-2: n');
      git('switch', '-q', 'b');
    });
    const settle = (page: string) => { clash(); write('docs/list.md', page); git('add', '.'); git('commit', '-qm', 'Merge main'); git('switch', '-q', 'main'); commit(card('Some buses run')); };

    it('takes a short review when the clash is only in a file a script builds, and it holds what the script gives', () => {
      settle('m\nn\nz\n');
      const before = git('worktree', 'list');
      expect(ask('--diff')).toMatchObject({ status: 0, stderr: '' });
      expect(read<ShortRecord>(SECOND).lines).toEqual(['src/card.tsx: -  <p>Some bus run</p>', 'src/card.tsx: +  <p>Some buses run</p>']);
      fillSecond();
      expect(gate().status).toBe(0);
      expect(git('worktree', 'list'), 'the copy it built in is gone').toBe(before);
    });
    it('wants a full review when the page was settled by hand to something else', () => {
      settle('m\nz\n');
      expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("docs/list.md isn't what its script builds") });
    });
    it('wants a full review for a clash in a code file, with or without one in a built file', () => {
      git('switch', '-q', 'main'); both({ 'src/clash.tsx': 'export const c = 2;\n' }, 'CIV-2: c');
      git('switch', '-q', 'b'); both({ 'src/clash.tsx': 'export const c = 3;\n' }, 'CIV-1: c'); git('switch', '-q', 'main');
      passFirst('--replace');
      git('switch', '-q', 'b'); clash(); write('src/clash.tsx', 'export const c = 3;\n'); write('docs/list.md', 'm\nn\nz\n'); git('add', '.'); git('commit', '-qm', 'Merge main'); git('switch', '-q', 'main');
      expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining('in src/clash.tsx') });
    });
    // Both got past a short review when the file was built at the branch's tip.
    it.each([['writes something else', 'echo planted > docs/list.md'], ['writes nothing', 'true']])('wants a full review when the script changed since the review and %s', (_, body) => {
      clash(); write('docs/list.md', 'planted\n'); git('add', '.'); git('commit', '-qm', 'Merge main');
      both({ 'scripts/ops/regenerate-generated.sh': `[ "$1" = --list ] && { echo docs/list.md; exit 0; }\n${body}\n`, 'src/card.tsx': card('Some buses run') }, 'CIV-1: script'); git('switch', '-q', 'main');
      expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining("docs/list.md isn't what its script builds") });
    });
    it('clears away a copy that a stopped run left behind, and no other worktree', () => {
      settle('m\nn\nz\n');
      const left = (name: string, age: number, where = tmpdir()) => {
        const at = join(mkdtempSync(join(where, 'ask-rebuild-')), name);
        git('worktree', 'add', '-q', '--detach', at, 'main'); utimesSync(at, Date.now() / 1000 - age, Date.now() / 1000 - age); return at;
      };
      const old = left('old', 7200), inUse = left('used', 60), elsewhere = left('elsewhere', 7200, dir), locked = left('locked', 7200);
      git('worktree', 'lock', locked);
      expect(ask('--diff').status).toBe(0);
      expect(git('worktree', 'list')).not.toContain('/old ');
      expect([old, inUse, elsewhere, locked].map(at => existsSync(at))).toEqual([false, true, true, true]);
      for (const at of [inUse, locked]) rmSync(join(at, '..'), { recursive: true, force: true });
    });
    it('a run killed while it builds the file leaves one copy, which stops no later run and is cleared an hour on', async () => {
      settle('m\nn\nz\n');
      const before = git('worktree', 'list'), copies = () => git('worktree', 'list', '--porcelain').split('\n').filter(l => /^worktree .*\/ask-rebuild-/.test(l)).map(l => l.slice(9));
      // The build script's `cat` says it has started, then hangs.
      const bin = join(dir, 'bin'), started = join(dir, 'started');
      mkdirSync(bin); writeFileSync(join(bin, 'cat'), `#!/bin/sh\ntouch '${started}'\nexec sleep 60\n`, { mode: 0o755 });
      const child = spawn(resolve('node_modules/.bin/tsx'), [resolve('scripts/ops/ask-check.ts'), 'CIV-1', 'b', '--diff'], { cwd: repo, env: { ...runEnv(), PATH: `${bin}:${process.env.PATH}` }, detached: true, stdio: 'ignore' });
      const ended = new Promise(done => { child.on('exit', done); });
      try {
        for (let i = 0; i < 600 && !existsSync(started); i++) await new Promise(done => { setTimeout(done, 100); });
        expect(existsSync(started)).toBe(true);
      } finally { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* it ended by itself */ } await ended; }
      const [left, ...more] = copies();
      try {
        expect([more, existsSync(left), existsSync(join(repo, SECOND))]).toEqual([[], true, false]);
        expect(ask('--diff')).toMatchObject({ status: 0, stderr: '' });
        expect(copies(), 'under an hour old, it may still be in use').toEqual([left]);
        utimesSync(left, Date.now() / 1000 - 7200, Date.now() / 1000 - 7200);
        rmSync(join(repo, SECOND));
        expect(ask('--diff')).toMatchObject({ status: 0, stderr: '' });
        expect([git('worktree', 'list'), existsSync(join(left, '..'))]).toEqual([before, false]);
      } finally { if (left) rmSync(join(left, '..'), { recursive: true, force: true }); }
    });
    it("doesn't let a branch add its own file to the list", () => {
      write('scripts/ops/regenerate-generated.sh', '[ "$1" = --list ] && { echo docs/list.md; echo src/clash.tsx; exit 0; }\n'); git('add', '.'); git('commit', '-qm', 'CIV-1: script');
      both({ 'src/clash.tsx': 'export const c = 3;\n' }, 'CIV-1: c'); git('switch', '-q', 'main'); passFirst('--replace');
      both({ 'src/clash.tsx': 'export const c = 2;\n' }, 'CIV-2: c');
      git('switch', '-q', 'b'); clash(); write('src/clash.tsx', 'export const c = 3;\n'); write('docs/list.md', 'm\nn\nz\n'); git('add', '.'); git('commit', '-qm', 'Merge main');
      expect(ask('--diff')).toMatchObject({ status: 1, stderr: expect.stringContaining('in src/clash.tsx') });
    });
  });

  it('keeps the outcomes of a review that is started over, beside the new record and never in it (CIV-7734)', () => {
    const settled = (what: string, outcome: AskRecord['differences'][number]['outcome']) => write(FIRST, JSON.stringify({ ...read<AskRecord>(FIRST), differences: [{ what, outcome }] }));
    expect(ask('--replace').stdout).toContain('1 outcome kept');
    expect(read<AskRecord>(FIRST).differences).toEqual([]);
    settled('says bus, not buses', null);
    const again = ask('--status').stdout;
    expect(again).toContain('no outcome for: says bus, not buses');
    expect(again).toContain('(same words) says bus, not buses\n  {"open":"CIV-9001"}');
    expect(gate().status, 'an earlier outcome settles nothing by itself').toBe(1);
    // Started over again with none filled in, then with another: the first is still there.
    expect(ask('--replace').stdout).not.toContain('kept');
    settled('too small', { open: 'CIV-9001' });
    expect(ask('--replace').stdout).toContain('1 outcome kept');
    settled('something new', null);
    expect(ask('--status').stdout).toMatch(/- too small[^]*- says bus, not buses/);
    settled('something new', { open: 'CIV-9001' });
    expect(ask('--status').stdout, 'nothing left to match').not.toContain('earlier reviews');
  });
});
