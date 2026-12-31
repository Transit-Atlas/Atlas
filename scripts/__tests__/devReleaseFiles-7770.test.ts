// CIV-7770: the dev server's kept release files. What must hold: the live pointer and anything not named by a release always
// come from storage, bytes that aren't storage's are never served, and whatever fails here falls through to the proxy.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerKept, devReleaseFiles, KEEP_FREE, releaseFile, releaseFileStore, send } from '../devReleaseFiles';
import { SLOW_TEST_TIMEOUT_MS } from '../ops/slowTestTimeout';

const R = 'atlas/releases/release-a1', ROUTE = `${R}/agencies/ttc.json`, TILES = `${R}/atlas.pmtiles`;
const etagOf = (text: string) => `"${createHash('md5').update(text).digest('hex')}"`;
const servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); vi.restoreAllMocks(); });

/** Storage, a dev server in front of it, and what each was asked. `next` answers as the proxy: 'from storage'. */
async function dev(over: { root?: string; room?: number; body?: (key: string) => Response } = {}) {
  const root = over.root ?? mkdtempSync(join(tmpdir(), 'dev-files-')), asked: string[] = [], encodings: unknown[] = [], proxied: string[] = [], pointer = { asked: 0, done: 0 };
  const files: Record<string, string> = { [ROUTE]: '{"routes":1}', [TILES]: '0123456789' };
  const fetchFile = (async (url: string, init?: { headers?: Record<string, string> }) => {
    encodings.push(init?.headers?.['accept-encoding']);
    const key = url.replace('http://storage/', '');
    asked.push(key);
    if (over.body) return over.body(key);
    const answer = key in files ? new Response(files[key], { headers: { etag: etagOf(files[key]), 'content-type': 'application/json' } }) : new Response('', { status: 404 });
    if (key === 'atlas/release.json') {
      const json = answer.json.bind(answer);
      pointer.asked++;
      // What is dropped goes as soon as the pointer is read, before the next setImmediate.
      answer.json = () => json().finally(() => { setImmediate(() => { pointer.done++; }); });
    }
    return answer;
  }) as unknown as typeof fetch;
  const store = releaseFileStore({ root, target: 'http://storage', fetchFile, room: () => over.room ?? 1e12 });
  const server = createServer((req, res) => { void answerKept(store, req, res, () => { proxied.push(req.url!); res.end('from storage'); }); });
  servers.push(server);
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  const get = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/atlas-data/${path}`, init);
  /** Old releases are dropped, or found to stay: the pointer is asked for before the new release's file is answered. */
  const dropped = () => until(() => { expect(pointer.done, 'the live pointer is still being read').toBe(pointer.asked); });
  return { root, asked, encodings, proxied, files, get, dropped };
}
vi.setConfig({ testTimeout: SLOW_TEST_TIMEOUT_MS });
// CIV-8058: each wait is for the thing itself, never a fixed time, which a busy machine can outlast.
const until = (check: () => void) => vi.waitFor(check, { timeout: 20_000, interval: 5 });
const claimOf = (root: string) => join(root, `${TILES.replaceAll('/', '_')}.claim`);
/** The tile file's fetch has ended, well or not: its claim is made before the page is answered, and goes last. */
const tilesDone = (root: string) => until(() => { expect(existsSync(claimOf(root)), 'the tile file is still being fetched').toBe(false); });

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
    const { root, get, asked, proxied } = await dev(), part = { headers: { range: 'bytes=2-4' } };
    expect(await (await get(TILES, part)).text()).toBe('from storage');
    await tilesDone(root);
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
    await until(() => { expect(open()).toBeLessThan(before + 10); });
    expect(() => send({ ...kept, file: `${file}.gone` }, {} as never, {} as never)).toThrow('ENOENT');
  });

  it('opens no file for a page that closed while the file was on its way', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dev-files-')), open = () => readdirSync('/dev/fd').length;
    const fetchFile = (async () => { await new Promise(setImmediate); return new Response('{"routes":1}', { headers: { etag: etagOf('{"routes":1}') } }); }) as unknown as typeof fetch;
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

  /** Opens the Map's route file of each release in turn, and says which releases are kept. */
  const opened = async (ids: string[], pointer: string) => {
    const { get, files, root, asked, dropped } = await dev();
    files['atlas/release.json'] = pointer;
    for (const id of ids) {
      const key = ROUTE.replace('a1', id);
      files[key] = id;
      await get(key);
      await dropped();
      await new Promise(done => { setTimeout(done, 20); }); // the newest is told by its folder's age, and two made in one tick have the same
    }
    return { kept: readdirSync(join(root, 'atlas/releases')).sort().map(name => name.slice(8)), get, asked, root };
  };

  it('keeps the live release and the newest other one, whichever was opened last (CIV-7776)', async () => {
    expect((await opened(['a1', 'b2', 'c3'], '{"releaseId":"release-c3"}')).kept).toEqual(['b2', 'c3']);
    expect((await opened(['c3', 'a1', 'b2'], '{"releaseId":"release-c3"}')).kept).toEqual(['b2', 'c3']);
  });

  it("keeps every release the live pointer names, so opening the Map again reads nothing twice (CIV-7776)", async () => {
    const ids = ['a1', 'b2', 'c3', 'd4', 'e5'], live = JSON.stringify({ releaseId: 'release-e5', agencyReuse: { ttc: 'release-a1', stm: 'release-b2', go: 'release-c3' } });
    const { kept, get, asked } = await opened(ids, live);
    expect(kept).toEqual(ids);
    const before = asked.length;
    for (const id of ids) expect(await (await get(ROUTE.replace('a1', id))).text()).toBe(id);
    expect(asked).toHaveLength(before);
  });

  it("drops an older release's tile files, and keeps the agency files the live one uses (CIV-7776)", async () => {
    const root = mkdtempSync(join(tmpdir(), 'dev-files-')), { get, files, dropped } = await dev({ root });
    files['atlas/release.json'] = JSON.stringify({ releaseId: 'release-c3', agencyReuse: { ttc: 'release-a1' } });
    await get(ROUTE);
    await get(TILES, { headers: { range: 'bytes=0-3' } });
    await tilesDone(root);
    expect(existsSync(join(root, TILES))).toBe(true);
    for (const id of ['b2', 'c3']) { files[ROUTE.replace('a1', id)] = id; await get(ROUTE.replace('a1', id)); await dropped(); }
    expect([existsSync(join(root, TILES)), existsSync(join(root, ROUTE))]).toEqual([false, true]);
  });

  it('keeps the newest release the pointer does not name beside the ones it does (CIV-7776)', async () => {
    const live = JSON.stringify({ releaseId: 'release-d4', agencyReuse: { ttc: 'release-c3' } });
    expect((await opened(['a1', 'b2', 'c3', 'd4'], live)).kept).toEqual(['b2', 'c3', 'd4']);
    expect((await opened(['a1', 'b2', 'd4', 'c3'], live)).kept).toEqual(['b2', 'c3', 'd4']);
  });

  it('drops nothing when the live pointer cannot be read (CIV-7776)', async () => {
    for (const pointer of ['', '{}']) expect((await opened(['a1', 'b2', 'c3'], pointer)).kept).toEqual(['a1', 'b2', 'c3']);
  });

  it('waits for another dev server that is fetching the tile file, but not for one that has ended', async () => {
    const part = { headers: { range: 'bytes=0-3' } };
    for (const [pid, asks] of [[String(process.ppid), []], ['999999999', [TILES]], ['', [TILES]]] as const) {
      const one = await dev();
      writeFileSync(claimOf(one.root), pid);
      if (pid) { mkdirSync(join(one.root, R), { recursive: true }); writeFileSync(join(one.root, `${TILES}.${pid}.part`), 'half'); }
      await one.get(TILES, part);
      if (asks.length) await tilesDone(one.root); // the other server's claim stays; a fetch would have been asked for before the page's answer
      expect(one.asked.filter(key => key === TILES), pid).toEqual(asks);
      if (pid) expect(existsSync(join(one.root, `${TILES}.${pid}.part`)), pid).toBe(!asks.length);
    }
  });

  it('goes on from what an ended dev server had of the tile file, and only when it is still the same file (CIV-7776)', async () => {
    const all = '0123456789';
    const storage = (etag: string, ranges: unknown[]) => (async (_url: string, init?: { headers?: Record<string, string> }) => {
      const { range, 'if-range': of } = init?.headers ?? {}, from = Number(/^bytes=(\d+)-$/.exec(range ?? '')?.[1] ?? 0);
      ranges.push(range);
      const rest = range && of === etag;
      return new Response(rest ? all.slice(from) : all, { status: rest ? 206 : 200, headers: { etag, 'content-length': String(rest ? all.length - from : all.length), ...(rest && { 'content-range': `bytes ${from}-9/10` }) } });
    }) as unknown as typeof fetch;
    // The same file; another one, whose start differs from what is here; and one with nothing to tell which it was.
    for (const [had, before, ranges] of [['0123', '"abc-2"', ['bytes=4-']], ['xxxx', '"old-2"', ['bytes=4-']], ['xxxx', '', [undefined]]] as const) {
      const root = mkdtempSync(join(tmpdir(), 'dev-files-')), asked: unknown[] = [];
      mkdirSync(join(root, R), { recursive: true });
      writeFileSync(join(root, `${TILES}.999999999.part`), had);
      writeFileSync(join(root, `${TILES}.etag`), before);
      writeFileSync(claimOf(root), '999999999');
      const store = releaseFileStore({ root, target: 'http://storage', fetchFile: storage('"abc-2"', asked), room: () => 1e12 });
      expect(store.tiles(TILES, 'release-a1')).toBeNull();
      await tilesDone(root);
      const kept = store.tiles(TILES, 'release-a1');
      expect(kept && readFileSync(kept.file, 'utf8'), had).toBe(all);
      expect(asked).toEqual(ranges);
      expect(readdirSync(join(root, R)).sort()).toEqual(['atlas.pmtiles', 'atlas.pmtiles.meta']);
    }
  });

  it('adds nothing to a half tile file when the part storage sent starts elsewhere (CIV-7776)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dev-files-'));
    mkdirSync(join(root, R), { recursive: true });
    writeFileSync(join(root, `${TILES}.999999999.part`), '0123');
    writeFileSync(join(root, `${TILES}.etag`), '"abc-2"');
    writeFileSync(claimOf(root), '999999999');
    const fetchFile = (async () => new Response('234567', { status: 206, headers: { etag: '"abc-2"', 'content-range': 'bytes 2-7/10' } })) as unknown as typeof fetch;
    const store = releaseFileStore({ root, target: 'http://storage', fetchFile, room: () => 1e12 });
    store.tiles(TILES, 'release-a1');
    await tilesDone(root);
    expect(store.kept(TILES)).toBeNull();
  });

  it('fetches a tile file again when the one here was cut short, though its ETag is no checksum', async () => {
    const body = () => new Response('0123456789', { headers: { etag: '"abc-2"' } }), part = { headers: { range: 'bytes=0-3' } };
    const one = await dev({ body });
    await one.get(TILES, part);
    await tilesDone(one.root);
    expect(await (await one.get(TILES, part)).text()).toBe('0123');
    writeFileSync(join(one.root, TILES), '012');
    const two = await dev({ root: one.root, body });
    expect(await (await two.get(TILES, part)).text()).toBe('from storage');
    await tilesDone(two.root);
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
