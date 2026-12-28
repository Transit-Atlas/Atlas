/**
 * CIV-7770: the dev server keeps a release's agency files and map tiles on this Mac, so a test browser opening the Map reads
 * them from storage once per release, not at every open (about 1,300 opens a day, and every read is billed).
 *
 * Only files whose name holds the release's id, which nothing rewrites once it is up. The pointer that says which release is
 * live (atlas/release.json) always comes from storage, so a new release shows as soon as it does without this. Only `vite`'s
 * own dev server on the public data uses it: no build, preview, www or beta page does.
 */
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Plugin } from 'vite';

const KEY = /^\/atlas-data\/(atlas\/releases\/(release-[a-z0-9]+)\/(?:agencies\/[a-z0-9][\w-]*\.json|[\w-]+\.pmtiles))$/;
/** The file a request asks for and its release; null for anything that isn't kept. */
export function releaseFile(url: string | undefined): { key: string; release: string; tiles: boolean } | null {
  const m = KEY.exec((url ?? '').split('?')[0]);
  return m && { key: m[1], release: m[2], tiles: m[1].endsWith('.pmtiles') };
}

/** Releases kept: the live one and the one before it, which a rollback or a comparison opens. */
export const KEEP_RELEASES = 2;
/** Disk left free: with less, nothing more is kept. */
export const KEEP_FREE = 20e9;
/** How long another dev server may take over a tile file before its claim is dropped. */
const CLAIM_MS = 10 * 60_000;

/** Whether a dev server is still there: a test script's own one often ends before a tile file has arrived. */
const running = (pid: number): boolean => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };

interface Meta { size: number; etag: string | null; type: string; cache: string | null }
export interface Kept extends Meta { file: string }

export function releaseFileStore({ root, target, fetchFile = fetch, room = () => { const { bavail, bsize } = statfsSync(root); return bavail * bsize; } }: {
  root: string; target: string; fetchFile?: typeof fetch; room?(): number;
}) {
  const pending = new Map<string, Promise<Kept | Response>>(), checked = new Set<string>();
  mkdirSync(root, { recursive: true });

  /** The kept file, if it is whole and its bytes are those storage gave the ETag of (a file sent in pieces has only its size). */
  function kept(key: string): Kept | null {
    const file = join(root, key);
    try {
      const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as Meta;
      const whole = statSync(file).size === meta.size;
      const md5 = /^(?:W\/)?"([0-9a-f]{32})"$/.exec(meta.etag ?? '')?.[1];
      if (whole && (checked.has(file) || !md5 || createHash('md5').update(readFileSync(file)).digest('hex') === md5)) { checked.add(file); return { ...meta, file }; }
    } catch { /* not there, or cut short */ }
    checked.delete(file);
    return null;
  }

  function dropOldReleases(release: string): void {
    const folder = join(root, 'atlas/releases');
    const others = readdirSync(folder).filter(name => name !== release).sort((a, b) => statSync(join(folder, b)).birthtimeMs - statSync(join(folder, a)).birthtimeMs);
    for (const old of others.slice(KEEP_RELEASES - 1)) rmSync(join(folder, old), { recursive: true, force: true });
  }

  async function load(key: string, release: string): Promise<Kept | Response> {
    // As it is stored: a compressed answer has no length to check, and its ETag is only roughly the file's.
    const answer = await fetchFile(`${target}/${key}`, { headers: { 'accept-encoding': 'identity' } });
    if (!answer.ok || !answer.body) return answer;
    const file = join(root, key), part = `${file}.${process.pid}.part`, isNew = !existsSync(join(root, 'atlas/releases', release));
    mkdirSync(dirname(file), { recursive: true });
    if (isNew) dropOldReleases(release);
    try {
      await pipeline(Readable.fromWeb(answer.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(part));
      const size = statSync(part).size, said = answer.headers.get('content-length');
      if (said && !answer.headers.get('content-encoding') && Number(said) !== size) throw new Error(`${basename(key)} came cut short`);
      const meta: Meta = { size, etag: answer.headers.get('etag'), type: answer.headers.get('content-type') ?? 'application/json', cache: answer.headers.get('cache-control') };
      renameSync(part, file);
      writeFileSync(`${file}.meta`, JSON.stringify(meta));
      const whole = kept(key);
      if (!whole) throw new Error(`${basename(key)} isn't what storage sent`);
      return whole;
    } catch (error) { for (const f of [part, file, `${file}.meta`]) rmSync(f, { force: true }); throw error; }
  }
  function once(key: string, release: string): Promise<Kept | Response> {
    let got = pending.get(key);
    if (!got) { got = load(key, release).finally(() => pending.delete(key)); pending.set(key, got); }
    return got;
  }

  return {
    kept,
    /** An agency file, kept from now on. A Response is storage's own refusal; null when there is no room. */
    async file(key: string, release: string): Promise<Kept | Response | null> {
      return kept(key) ?? (room() < KEEP_FREE ? null : once(key, release));
    },
    /** The tile file if it is here; else null, and it is fetched for later: a page needs a few parts of a file of 300 MB. */
    tiles(key: string, release: string): Kept | null {
      const have = kept(key);
      if (have || pending.has(key) || room() < KEEP_FREE) return have;
      const claim = join(root, `${key.replaceAll('/', '_')}.claim`);
      try { if (Date.now() - statSync(claim).mtimeMs > CLAIM_MS || !running(Number(readFileSync(claim, 'utf8')))) rmSync(claim, { force: true }); } catch { /* no claim */ }
      try { writeFileSync(claim, String(process.pid), { flag: 'wx' }); } catch { return null; } // another dev server is fetching it
      void once(key, release).catch(() => {}).finally(() => rmSync(claim, { force: true }));
      return null;
    },
  };
}
type Store = ReturnType<typeof releaseFileStore>;

export function send(kept: Kept, req: IncomingMessage, res: ServerResponse): void {
  const fd = openSync(kept.file, 'r'); // first: one dropped a moment ago is then read from storage
  res.setHeader('Content-Type', kept.type);
  res.setHeader('Accept-Ranges', 'bytes');
  if (kept.etag) res.setHeader('ETag', kept.etag);
  if (kept.cache) res.setHeader('Cache-Control', kept.cache);
  const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
  const from = m ? Number(m[1]) : 0, to = m ? Math.min(Number(m[2]), kept.size - 1) : kept.size - 1;
  if (m && from > to) { closeSync(fd); res.statusCode = 416; res.end(); return; }
  if (m) { res.statusCode = 206; res.setHeader('Content-Range', `bytes ${from}-${to}/${kept.size}`); }
  res.setHeader('Content-Length', String(to - from + 1));
  // `pipeline` closes the file too when the browser stops reading; `pipe` would leave it open.
  pipeline(createReadStream(kept.file, { fd, start: from, end: Math.max(from, to) }), res).catch(() => {});
}

/** Answers a kept file; `next` (the proxy to storage) takes everything else, and whatever goes wrong here. */
export async function answerKept(store: Store, req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
  const want = req.method === 'GET' ? releaseFile(req.url) : null;
  if (!want) { next(); return; }
  try {
    const got = want.tiles ? (/^bytes=\d+-\d+$/.test(req.headers.range ?? '') ? store.tiles(want.key, want.release) : null)
      : req.headers.range ? null : await store.file(want.key, want.release);
    if (!got) { next(); return; }
    if (got instanceof Response) { res.statusCode = got.status; res.end(); return; } // asked once, not again through the proxy
    if (!res.destroyed) send(got, req, res); // a page that closed while the file was on its way: nothing would close the file
  } catch (error) { console.warn(`[release files] ${String(error)}; read from storage instead`); if (!res.headersSent) next(); }
}

/** Where the files are: shared by every worktree's dev server. `ATLAS_RELEASE_FILES=off` reads everything from storage. */
const ROOT = join(homedir(), 'Library/Caches/atlas-release-files');
export function devReleaseFiles(target: string, publicData: string, setting = process.env.ATLAS_RELEASE_FILES): Plugin {
  return {
    name: 'dev-release-files',
    apply: 'serve',
    configureServer(server) {
      // Only the public data itself: staging, or a cloud job's own copy, isn't kept under its name.
      if (target !== publicData || setting === 'off' || process.env.VITEST) return;
      let store: Store;
      try { store = releaseFileStore({ root: setting || ROOT, target }); } catch (error) { console.warn(`[release files] ${String(error)}; reading from storage`); return; }
      server.middlewares.use((req, res, next) => { void answerKept(store, req, res, next); });
    },
  };
}
