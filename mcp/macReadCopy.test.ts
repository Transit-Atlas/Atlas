import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { splitStore, urlReader } from '../shared/mcpSplitStore';
import { keptOnMac } from './macReadCopy';

const BASE = 'https://data.invalid/atlas/releases/release-a/mcp', DAY = 24 * 60 * 60_000;
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'mac-read-copy-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** Storage with one file, counting what it is asked for. */
function storage(body = 'abcdef', status = 200) {
  const asked: string[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('range');
    asked.push(`${url} ${range ?? ''}`);
    const m = /bytes=(\d+)-(\d+)/.exec(range ?? '');
    return status !== 200 ? new Response('', { status }) : m ? new Response(body.slice(+m[1], +m[2] + 1), { status: 206 }) : new Response(body);
  }) as typeof fetch;
  return { get, asked };
}
const ONE = '2020-01-01T10:00:00Z', TWO = '2020-01-02T10:00:00Z';
const open = (get: typeof fetch, builtAt: string | undefined = ONE, more = {}) => keptOnMac(BASE, builtAt, get, { root, isMac: true, off: false, room: () => 1e12, ...more });

describe('the copy of Studio files on this Mac (CIV-7818)', () => {
  it('reads a file, and each part of one, from storage once however often scripts start', async () => {
    const s = storage(), part = { headers: { Range: 'bytes=1-2' } };
    for (let start = 0; start < 3; start++) {
      const get = open(s.get);
      expect(await (await get(`${BASE}/a.json`)).text()).toBe('abcdef');
      const cut = await get(`${BASE}/a.json`, part);
      expect([cut.status, await cut.text()]).toEqual([206, 'bc']);
    }
    expect(s.asked).toHaveLength(2);
  });

  it('starts again when the daily rebuild rewrites the release, so no old file is given', async () => {
    await (await open(storage('old').get)(`${BASE}/a.json`)).text();
    expect(await (await open(storage('new').get, TWO)(`${BASE}/a.json`)).text()).toBe('new');
  });

  it('remembers a file that is not there, and never a failure', async () => {
    const none = storage('', 404), broken = storage('', 503);
    for (let i = 0; i < 2; i++) expect((await open(none.get)(`${BASE}/none.json`)).status).toBe(404);
    for (let i = 0; i < 2; i++) expect((await open(broken.get)(`${BASE}/b.json`)).status).toBe(503);
    expect([none.asked.length, broken.asked.length]).toEqual([1, 2]);
  });

  it('keeps nothing off a Mac, when switched off, without a build time, or with little disk left', () => {
    const { get } = storage();
    for (const reader of [open(get, ONE, { isMac: false }), open(get, ONE, { off: true }), keptOnMac(BASE, undefined, get, { root, isMac: true, off: false }), open(get, ONE, { room: () => 1e9 }), open(get, 'not a time'),
      open(get, ONE, { now: Date.parse(ONE) + 5 * 60_000 }) /* a build's first minutes, when the file from before it can still be handed out */]) expect(reader).toBe(get);
  });

  it('drops a copy nothing has used for two days', () => {
    const { get } = storage(), now = Date.now();
    open(get, '2020-01-03T10:00:00Z', { now: now - 3 * DAY });
    open(get, TWO, { now: now - DAY });
    open(get, ONE, { now });
    expect(readdirSync(root)).toHaveLength(2);
  });

  it('serves the split reader, and a second one reads nothing', async () => {
    const asked: string[] = [];
    const get = (async (url: string) => { asked.push(url); return url.endsWith('manifest.json') ? Response.json({ builtAt: 'one' }) : url.endsWith('catalog.json') ? Response.json([]) : new Response('', { status: 404 }); }) as typeof fetch;
    const first = await splitStore(urlReader(BASE, undefined, open(get))).catalog(), n = asked.length;
    expect(await splitStore(urlReader(BASE, undefined, open(get))).catalog()).toEqual(first);
    expect([n > 0, asked.length]).toEqual([true, n]);
  });
});
