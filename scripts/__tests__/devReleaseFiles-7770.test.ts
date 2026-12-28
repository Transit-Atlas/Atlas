// CIV-7770: the dev server's kept release files. What must hold: the live pointer and anything not named by a release always
// come from storage, bytes that aren't storage's are never served, and whatever fails here falls through to the proxy.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerKept, devReleaseFiles, KEEP_FREE, releaseFile, releaseFileStore, send } from '../devReleaseFiles';

const R = 'atlas/releases/release-a1', ROUTE = `${R}/agencies/ttc.json`, TILES = `${R}/atlas.pmtiles`;
const etagOf = (text: string) => `"${createHash('md5').update(text).digest('hex')}"`;
const servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); vi.restoreAllMocks(); });

/** Storage, a dev server in front of it, and what each was asked. `next` answers as the proxy: 'from storage'. */
async function dev(over: { root?: string; room?: number; body?: (key: string) => Response } = {}) {
  const root = over.root ?? mkdtempSync(join(tmpdir(), 'dev-files-')), asked: string[] = [], encodings: unknown[] = [], proxied: string[] = [];
  const files: Record<string, string> = { [ROUTE]: '{"routes":1}', [TILES]: '0123456789' };
  const fetchFile = (async (url: string, init?: { headers?: Record<string, string> }) => {
    encodings.push(init?.headers?.['accept-encoding']);
    const key = url.replace('http://storage/', '');
    asked.push(key);
    if (over.body) return over.body(key);
    return key in files ? new Response(files[key], { headers: { etag: etagOf(files[key]), 'content-type': 'application/json' } }) : new Response('', { status: 404 });
  }) as unknown as typeof fetch;
  const store = releaseFileStore({ root, target: 'http://storage', fetchFile, room: () => over.room ?? 1e12 });
  const server = createServer((req, res) => { void answerKept(store, req, res, () => { proxied.push(req.url!); res.end('from storage'); }); });
  servers.push(server);
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  const get = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/atlas-data/${path}`, init);
  return { root, asked, encodings, proxied, files, get };
}
const settled = () => new Promise(done => { setTimeout(done, 80); });

describe("the dev server's kept release files (CIV-7770)", () => {
  it('reads an agency file from storage once, for every page and every dev server', async () => {
    const one = await dev();
    for (let i = 0; i < 3; i++) expect(await (await one.get(`${ROUTE}?v=release-a1`)).text()).toBe('{"routes":1}');
    await Promise.all([1, 2, 3].map(() => one.get(ROUTE)));
    const two = await dev({ root: one.root }), again = await two.get(ROUTE);
    expect([await again.text(), again.headers.get('etag'), again.headers.get('content-type')]).toEqual(['{"routes":1}', etagOf('{"routes":1}'), 'application/json']);
    expect([one.asked, two.asked, one.proxied]).toEqual([[ROUTE], [], []]);
  });

  it('gives a new release its own files', async () => {
    const { get, files, asked } = await dev();
    await get(ROUTE);
    const next = ROUTE.replace('a1', 'b2');
    files[next] = '{"routes":2}';
    expect(await (await get(next)).text()).toBe('{"routes":2}');
    expect(asked).toEqual([ROUTE, next]);
  });

  it('never keeps the live pointer, or a file that is rewritten under its name', async () => {
    const { get, proxied, asked } = await dev();
    const others = ['atlas/release.json', 'atlas/data-version.json', 'atlas/ttc.json', 'atlas/ttc-timetable.json', `${R}/manifest.json`, `${R}/mcp/manifest.json`, `${R}/mcp/agencies/ttc/stops.json`, 'atlas/runs/1/ttc.json'];
    for (const key of others) { await get(key); expect(releaseFile(`/atlas-data/${key}`), key).toBeNull(); }
    expect(releaseFile(`/beta-data/${ROUTE}`)).toBeNull();
    expect(releaseFile(`/atlas-data/${R}/agencies/..%2f..%2frelease.json`)).toBeNull();
    expect(proxied.length).toBe(others.length);
    expect(asked).toEqual([]);
  });

  it('serves parts of the tile file once it is here, and storage answers until then', async () => {
    const { get, asked, proxied } = await dev(), part = { headers: { range: 'bytes=2-4' } };
    expect(await (await get(TILES, part)).text()).toBe('from storage');
    await settled();
    const got = await get(TILES, part);
    expect([got.status, await got.text(), got.headers.get('content-range')]).toEqual([206, '234', 'bytes 2-4/10']);
    expect((await get(TILES, { headers: { range: 'bytes=8-99' } })).headers.get('content-range')).toBe('bytes 8-9/10');
    expect((await get(TILES, { headers: { range: 'bytes=50-99' } })).status).toBe(416);
    expect([asked, proxied.length]).toEqual([[TILES], 1]);
  });

  it('asks storage again for a kept file that was damaged, cut short or left half written', async () => {
    const one = await dev();
    await one.get(ROUTE);
    for (const bad of ['{"routes":9}', '{"rou']) {
      writeFileSync(join(one.root, ROUTE), bad);
      const two = await dev({ root: one.root });
      expect(await (await two.get(ROUTE)).text()).toBe('{"routes":1}');
      expect(two.asked).toEqual([ROUTE]);
    }
    const half = await dev();
    await half.get(ROUTE);
    writeFileSync(join(half.root, `${ROUTE}.meta`), '{"si');
    expect(await (await (await dev({ root: half.root })).get(ROUTE)).text()).toBe('{"routes":1}');
  });

  it('checks the bytes against a weak ETag too, and asks for the file as it is stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { get, root, encodings } = await dev({ body: () => new Response('other', { headers: { etag: `W/${etagOf('{"routes":1}')}` } }) });
    expect(await (await get(ROUTE)).text()).toBe('from storage');
    expect(readdirSync(join(root, R, 'agencies'))).toEqual([]);
    expect(encodings).toEqual(['identity']);
  });

  it('closes the file when the browser stops reading, and reads from storage when the file has just been dropped', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dev-files-')), file = join(root, 'big'), size = 5_000_000;
    writeFileSync(file, Buffer.alloc(size));
    const kept = { file, size, etag: null, type: 'application/json', cache: null };
    const server = createServer((req, res) => send(kept, req, res));
    servers.push(server);
    await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
    const open = () => readdirSync('/dev/fd').length, before = open();
    await Promise.all(Array.from({ length: 30 }, () => new Promise<void>(done => {
      const req = request({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', agent: false }, res => { res.once('data', () => { req.destroy(); done(); }); });
      req.on('error', () => {});
      req.end();
    })));
    await settled();
    await settled();
    expect(open()).toBeLessThan(before + 10);
    expect(() => send({ ...kept, file: `${file}.gone` }, {} as never, {} as never)).toThrow('ENOENT');
  });

  it('opens no file for a page that closed while the file was on its way', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dev-files-')), open = () => readdirSync('/dev/fd').length;
    const fetchFile = (async () => { await settled(); return new Response('{"routes":1}', { headers: { etag: etagOf('{"routes":1}') } }); }) as unknown as typeof fetch;
    const store = releaseFileStore({ root, target: 'http://storage', fetchFile, room: () => 1e12 }), before = open();
    const pages = Array.from({ length: 20 }, () => ({ destroyed: true, headersSent: false, setHeader: vi.fn() }));
    await Promise.all(pages.map(res => answerKept(store, { method: 'GET', url: `/atlas-data/${ROUTE}`, headers: {} } as never, res as never, () => {})));
    expect(pages.every(res => res.setHeader.mock.calls.length === 0)).toBe(true);
    expect(open()).toBeLessThan(before + 10);
  });

  it('lets the dev server start when the files have nowhere to go', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv('VITEST', '');
    const blocked = join(mkdtempSync(join(tmpdir(), 'dev-files-')), 'file'), use = vi.fn();
    writeFileSync(blocked, '');
    (devReleaseFiles('https://p', 'https://p', join(blocked, 'x')).configureServer as (server: unknown) => void)({ middlewares: { use } });
    expect(use).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('leaves it to the proxy when storage sends wrong bytes, does not answer, or the disk is nearly full', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrong = await dev({ body: () => new Response('other', { headers: { etag: etagOf('{"routes":1}') } }) });
    expect(await (await wrong.get(ROUTE)).text()).toBe('from storage');
    expect(readdirSync(join(wrong.root, R, 'agencies'))).toEqual([]);
    const down = await dev({ body: () => { throw new Error('offline'); } });
    expect(await (await down.get(ROUTE)).text()).toBe('from storage');
    const full = await dev({ room: KEEP_FREE - 1 });
    expect(await (await full.get(ROUTE)).text()).toBe('from storage');
    await full.get(TILES, { headers: { range: 'bytes=0-1' } });
    expect([full.asked, existsSync(join(full.root, 'atlas'))]).toEqual([[], false]);
  });

  it("passes on storage's own refusal without asking twice or keeping it", async () => {
    const { get, asked, proxied, files } = await dev(), none = `${R}/agencies/none.json`;
    expect((await get(none)).status).toBe(404);
    expect([asked, proxied]).toEqual([[none], []]);
    files[none] = '{}';
    expect((await get(none)).status).toBe(200);
  });

  it('keeps two releases, and drops the older ones', async () => {
    const { get, files, root } = await dev();
    for (const id of ['a1', 'b2', 'c3']) {
      const key = ROUTE.replace('a1', id);
      files[key] = id;
      await get(key);
      await settled();
    }
    expect(readdirSync(join(root, 'atlas/releases')).sort()).toEqual(['release-b2', 'release-c3']);
  });

  it('waits for another dev server that is fetching the tile file, but not for one that has ended', async () => {
    const part = { headers: { range: 'bytes=0-3' } }, claim = (root: string) => join(root, `${TILES.replaceAll('/', '_')}.claim`);
    for (const [pid, asks] of [[String(process.ppid), []], ['999999999', [TILES]], ['', [TILES]]] as const) {
      const one = await dev();
      writeFileSync(claim(one.root), pid);
      await one.get(TILES, part);
      await settled();
      expect(one.asked, pid).toEqual(asks);
    }
  });

  it('fetches a tile file again when the one here was cut short, though its ETag is no checksum', async () => {
    const body = () => new Response('0123456789', { headers: { etag: '"abc-2"' } }), part = { headers: { range: 'bytes=0-3' } };
    const one = await dev({ body });
    await one.get(TILES, part);
    await settled();
    expect(await (await one.get(TILES, part)).text()).toBe('0123');
    writeFileSync(join(one.root, TILES), '012');
    const two = await dev({ root: one.root, body });
    expect(await (await two.get(TILES, part)).text()).toBe('from storage');
    await settled();
    expect(await (await two.get(TILES, part)).text()).toBe('0123');
  });

  it('is off for other data than the public one, and never part of a build', () => {
    vi.stubEnv('VITEST', '');
    const plugin = devReleaseFiles('https://staging.example', 'https://public.example', mkdtempSync(join(tmpdir(), 'dev-files-')));
    const use = vi.fn();
    (plugin.configureServer as (server: unknown) => void)({ middlewares: { use } });
    expect(use).not.toHaveBeenCalled();
    expect(plugin.apply).toBe('serve');
    (devReleaseFiles('https://p', 'https://p', 'off').configureServer as (server: unknown) => void)({ middlewares: { use } });
    expect(use).not.toHaveBeenCalled();
    (devReleaseFiles('https://p', 'https://p', mkdtempSync(join(tmpdir(), 'dev-files-'))).configureServer as (server: unknown) => void)({ middlewares: { use } });
    expect(use).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });
});
