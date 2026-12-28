import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { holdRun, readHeldFile, readHeldRun, sendHeldRun, writeHeldRun } from '../heldRunFiles';
import { unchangedSkipper } from '../unchangedUploads';

const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const all = async (tasks: Array<() => Promise<void>>) => { for (const t of tasks) await t(); };

describe("a rebuild's agency files wait on its machine (CIV-7610)", () => {
  let dir: string;
  const run = { prefix: 'atlas/runs/9', slugs: ['ttc', 'yrt'], suffixes: ['', '-stops'], madeAt: '2026-12-28T06:00:00.000Z' };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'held-'));
    // grt was refused: its files are here, but not in the list.
    for (const slug of [...run.slugs, 'grt']) { mkdirSync(join(dir, slug)); for (const s of [...run.suffixes, '-timetable']) writeFileSync(join(dir, slug, `${slug}${s}.json`), `${slug}${s}`); }
    writeHeldRun(run, dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const store = (files: Record<string, string>, failAfter = Infinity) => {
    const puts: string[] = [];
    return {
      files, puts,
      list: async (prefix: string) => Object.entries(files).filter(([k]) => k.startsWith(prefix)).map(([key, b]) => ({ key, size: b.length, etag: md5(b) })),
      putFile: async (key: string, path: string) => { if (puts.length >= failAfter) throw new Error('broke off'); puts.push(key); files[key] = readFileSync(path, 'utf8'); },
      put: async (key: string, body: string) => { puts.push(key); files[key] = body; },
    };
  };

  it('are read there, never a refused agency or a file that does not go up, and only by their own run', () => {
    const held = readHeldRun('atlas/runs/9', dir);
    expect(readHeldFile(held, 'ttc', '-stops', dir)).toBe('ttc-stops');
    expect(readHeldFile(held, 'grt', '', dir)).toBeNull();
    expect(readHeldFile(held, 'ttc', '-timetable', dir)).toBeNull();
    expect(() => readHeldRun('atlas/runs/8', dir)).toThrow(/for atlas\/runs\/9/);
    rmSync(join(dir, 'yrt'), { recursive: true });
    expect(() => readHeldFile(held, 'yrt', '', dir)).toThrow();
  });

  it('are dated when made, and the mark a refresh reads goes up before they are listed', async () => {
    const puts: string[] = [], start = Date.now();
    const { madeAt: _, ...made } = run;
    await holdRun({ ...made, prefix: 'atlas/runs/10' }, async key => { puts.push(key); expect(() => readHeldRun('atlas/runs/10', dir)).toThrow(); }, dir);
    expect(puts).toEqual(['atlas/rebuild-made.json']);
    expect(Date.parse(readHeldRun('atlas/runs/10', dir).madeAt)).toBeGreaterThanOrEqual(start);
  });

  it('go up with the mark last, and a broken try is finished with only what is missing', async () => {
    const s = store({}, 3);
    await expect(sendHeldRun(run, s, all, dir)).rejects.toThrow('broke off');
    expect(s.files['atlas/runs/9/complete']).toBeUndefined();
    const again = store(s.files);
    expect(await sendHeldRun(run, again, all, dir)).toEqual({ sent: 1, there: 3 });
    expect(again.puts).toEqual(['atlas/runs/9/yrt-stops.json', 'atlas/runs/9/complete']);
    expect(JSON.parse(s.files['atlas/runs/9/complete'])).toEqual({ files: 4, madeAt: run.madeAt });
    expect(Object.keys(s.files).some(k => k.includes('grt'))).toBe(false);
  });

  it('are the only ones packed when a run stops', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'list-'));
    try {
      const list = () => execFileSync('node', [resolve('.github/scripts/held-run-list.mjs')], { cwd, encoding: 'utf8' }).trim();
      expect(list()).toBe('');
      mkdirSync(join(cwd, 'tmp/derived-reprocess'), { recursive: true });
      writeHeldRun(run, join(cwd, 'tmp/derived-reprocess'));
      expect(list().split('\n')).toEqual(['held-run.json', 'ttc/ttc.json', 'ttc/ttc-stops.json', 'yrt/yrt.json', 'yrt/yrt-stops.json'].map(f => `tmp/derived-reprocess/${f}`));
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
});

describe('a refresh leaves out files the store already has, by their bytes (CIV-7610)', () => {
  const at = (h: number) => new Date(Date.UTC(2026, 11, 28, h));
  const file = (key: string, body: string, h: number, etag = md5(body)) => ({ key, lastModified: at(h), size: body.length, etag });
  const skipper = (top: ReturnType<typeof file>[], fails = false) => {
    const puts: string[] = [], warned: string[] = [];
    let lists = 0;
    const s = unchangedSkipper({ listTopLevel: async () => { lists++; if (fails) throw new Error('403'); return top; }, put: async key => { puts.push(key); } }, l => warned.push(l));
    return { s, puts, warned, lists: () => lists };
  };

  it('sends a changed file of the same size, a new one and one stored in parts, and not one with the same bytes', async () => {
    const t = skipper([file('atlas/a.json', 'same é', 1), file('atlas/b.json', 'old', 1), file('atlas/c.json', 'big', 1, `${md5('big')}-2`)]);
    await Promise.all([t.s.put('atlas/a.json', 'same é'), t.s.put('atlas/b.json', 'new'), t.s.put('atlas/c.json', 'big'), t.s.put('atlas/d.json', 'x')]);
    expect(t.puts.sort()).toEqual(['atlas/b.json', 'atlas/c.json', 'atlas/d.json']);
    expect(t.s.counts()).toEqual({ sent: 3, same: 1 });
    expect(t.lists()).toBe(1);
  });

  it('sends everything when the stored files cannot be listed', async () => {
    const t = skipper([file('atlas/a.json', 'same', 1)], true);
    await t.s.put('atlas/a.json', 'same');
    expect(t.puts).toEqual(['atlas/a.json']);
    expect(t.warned[0]).toContain('every file is sent');
  });

  it('sends a matching file older than the last rebuild, which may still be finished and replace it', async () => {
    const t = skipper([file('atlas/a.json', 'same', 1), file('atlas/rebuild-made.json', '{}', 2), file('atlas/b.json', 'same', 3)]);
    await t.s.put('atlas/a.json', 'same');
    await t.s.put('atlas/b.json', 'same');
    expect(t.puts).toEqual(['atlas/a.json']);
  });

  it('goes back to sending a file after writing it', async () => {
    const t = skipper([file('atlas/a.json', 'one', 1)]);
    await t.s.put('atlas/a.json', 'two');
    await t.s.put('atlas/a.json', 'one');
    expect(t.puts).toEqual(['atlas/a.json', 'atlas/a.json']);
  });
});
