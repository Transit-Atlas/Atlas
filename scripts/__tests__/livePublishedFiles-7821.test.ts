/** CIV-7821: a published Live file that can't be read stops the report; it never counts as "not published". */
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { savePublished, type PublishedStore } from '../live/live-published-files';

const out = () => mkdtempSync(join(tmpdir(), 'live-published-'));
const PREFIX = 'atlas/live/ttc/';
/** A store holding these files; `refuse` answers as storage does when it is busy, `gone` as if the file had just disappeared. */
const store = (names: string[], { refuse, gone }: { refuse?: string; gone?: string } = {}): PublishedStore => ({
  list: async () => names,
  get: async key => {
    const name = key.slice(PREFIX.length);
    if (name === refuse) throw new Error('429 too many requests');
    return name === gone ? null : `"${name}"`;
  },
});
const ALL = ['504.json', '505.json', 'agency.json', 'manifest.json'];

describe('the copy of the published Live files', () => {
  it('saves every published file, and nothing from other names in the folder', async () => {
    const dir = out();
    expect(await savePublished('ttc', dir, store([...ALL, 'notes.txt']))).toEqual(ALL);
    expect(readdirSync(dir).sort()).toEqual(ALL);
    expect(readFileSync(join(dir, '504.json'), 'utf8')).toBe('"504.json"');
  });
  it('stops on a refused manifest and on a refused route file', async () => {
    await expect(savePublished('ttc', out(), store(ALL, { refuse: 'manifest.json' }))).rejects.toThrow(/429/);
    await expect(savePublished('ttc', out(), store(ALL, { refuse: '505.json' }))).rejects.toThrow(/429/);
  });
  it('stops when a listed file reads as missing, or files are there without a manifest', async () => {
    await expect(savePublished('ttc', out(), store(ALL, { gone: '505.json' }))).rejects.toThrow(/505\.json is listed as published/);
    await expect(savePublished('ttc', out(), store(['504.json']))).rejects.toThrow(/manifest\.json is not/);
  });
  it('a new route is simply not there, and a first publish saves nothing', async () => {
    const dir = out();
    await savePublished('ttc', dir, store(ALL));
    expect(readdirSync(dir)).not.toContain('999.json');
    expect(await savePublished('ttc', out(), store([]))).toEqual([]);
  });
  it('the report run reads them from storage before it builds, and hides no failure', () => {
    const workflow = readFileSync(resolve('.github/workflows/live-report-refresh.yml'), 'utf8');
    const step = workflow.slice(workflow.indexOf('- name: Save a copy of the published files'), workflow.indexOf('- name: Build the report files'));
    expect(step).toContain('live-published-files.ts ttc --out "$LIVE_DATA/review/published"');
    expect(step).not.toMatch(/\|\||continue-on-error|curl/);
    expect(workflow).toContain('live-publish.ts ttc --previous "$LIVE_DATA/review/published"');
  });
});
