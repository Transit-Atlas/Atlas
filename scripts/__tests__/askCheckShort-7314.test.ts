import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AskRecord } from '../ops/askCheck';
import { shapesOf, type ShortRecord } from '../ops/askCheckShort';

// CIV-7314: after a full review passed, a review of only the difference counts, for wording, a named list or a fix it asked for.
describe('what a change is made of', () => {
  const kinds = (before: string, after: string, path = 'src/a.tsx', asked: string[] = []) => {
    const r = shapesOf(path, before, after, n => asked.includes(n));
    return r.refused.length ? 'full review' : [...r.shapes].join();
  };
  it('takes words, a named list and plain markup', () => {
    expect(kinds('const a = <p>Every bus</p>;', 'const a = <p>Each bus</p>;')).toBe('wording');
    expect(kinds('const a = <p title="Buses here">{n} buses</p>;', 'const a = <p title="Buses at this stop">{n} trips</p>;')).toBe('wording');
    expect(kinds('const note = (n: number) => `Only ${n} buses run`;', 'const note = (n: number) => `Just ${n} buses run`;', 'shared/noticeCopy.ts')).toBe('wording');
    expect(kinds("const CITIES = ['Halifax'];", "const CITIES = ['Halifax', 'Regina'];")).toBe('named list');
    expect(kinds('const a = <div><p>Bus</p></div>;', 'const a = <div><BackLink to="/map" /><p>Bus</p></div>;')).toBe('fix');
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
  const card = (words: string, sum = 'trips / hours') => `export const n = (trips: number, hours: number) => ${sum};\nexport const Card = () => (\n  <p>${words}</p>\n);\n`;
  const commit = (text: string) => { git('switch', '-q', 'b'); write('src/card.tsx', text); git('commit', '-qam', 'CIV-1: card'); git('switch', '-q', 'main'); };
  /** The full review, passed, with one difference left open on another item. */
  const passFirst = () => {
    expect(ask().status).toBe(0);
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
    writeFileSync(join(dir, 'item.json'), JSON.stringify({ id: 'CIV-1', title: 'Card', description: 'Ryan: "say how many buses run"', comments: [] }));
    writeFileSync(join(dir, 'states.json'), JSON.stringify({ 'CIV-9001': true }));
    git('init', '-q', '-b', 'main');
    write('src/card.tsx', card('Old words')); write('src/page.tsx', "import { Card } from './card';\nexport const Page = Card;\n"); write('src/other.tsx', 'export const o = 1;\n');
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
});
