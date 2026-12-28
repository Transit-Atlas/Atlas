/**
 * CIV-7770: the dev server keeps a release's agency files and map tiles on this Mac, so a test browser opening the Map reads
 * them from storage once per release, not at every open (about 1,300 opens a day, and every read is billed).
 *
 * Only files whose name holds the release's id, which nothing rewrites once it is up. The pointer that says which release is
 * live (atlas/release.json) always comes from storage, so a new release shows as soon as it does without this. Only `vite`'s
 * own dev server on the public data uses it: no build, preview, www or beta page does.
 */
import '../shared/count-reads.mjs';
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Plugin } from 'vite';
import { agencyReuseHolders, type AgencyFilePointer } from '../shared/agencyReuse';
import { RELEASE_POINTER_KEY } from '../shared/rules/paths';

const KEY = /^\/atlas-data\/(atlas\/releases\/(release-[a-z0-9]+)\/(?:agencies\/[a-z0-9][\w-]*\.json|[\w-]+\.pmtiles))$/;
/** The file a request asks for and its release; null for anything that isn't kept. */
export function releaseFile(url: string | undefined): { key: string; release: string; tiles: boolean } | null {
  const m = KEY.exec((url ?? '').split('?')[0]);
  return m && { key: m[1], release: m[2], tiles: m[1].endsWith('.pmtiles') };
}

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
  const pending = new Map<string, Promise<Kept | Response>>(), checked = new Set<string>(), seen = new Set<string>();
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

  /**
   * Keeps every release the live pointer names (its own and those that hold its reused agencies, CIV-6370) and the newest other
   * one, and drops the rest. With no pointer to go by, nothing is dropped.
   */
  async function dropOldReleases(release: string): Promise<void> {
    const folder = join(root, 'atlas/releases');
    if (readdirSync(folder).length <= 2) return; // the live one and one other: nothing to drop
    const answer = await fetchFile(`${target}/${RELEASE_POINTER_KEY}`, { cache: 'no-store' });
    const live = await answer.json() as Partial<AgencyFilePointer>;
    if (!answer.ok || !live.releaseId) return;
    const holders = agencyReuseHolders(live), here = readdirSync(folder), born = (name: string) => statSync(join(folder, name)).birthtimeMs;
    const others = here.filter(name => name !== live.releaseId && name !== release).sort((a, b) => born(b) - born(a));
    // The newest one the pointer doesn't name stays too: the one this page asked for, unless the pointer names that.
    const spare = release === live.releaseId || holders.includes(release) ? others.find(name => !holders.includes(name)) : release;
    for (const old of others.filter(name => name !== spare)) {
      if (!holders.includes(old)) { rmSync(join(folder, old), { recursive: true, force: true }); continue; }
      for (const tiles of readdirSync(join(folder, old)).filter(name => name.includes('.pmtiles'))) rmSync(join(folder, old, tiles), { force: true }); // 300 MB, and only its agency files are used
    }
  }

  /** What an ended dev server had of a file, which `tiles` left under this one's name; null when there is none, or no ETag to go on from. */
  function half(file: string, part: string): { size: number; etag: string } | null {
    try {
      const etag = readFileSync(`${file}.etag`, 'utf8'), { size } = statSync(part);
      return size && /^"/.test(etag) ? { size, etag } : null;
    } catch { return null; }
  }

  async function load(key: string, release: string): Promise<Kept | Response> {
    // As it is stored: a compressed answer has no length to check, and its ETag is only roughly the file's.
    const file = join(root, key), part = `${file}.${process.pid}.part`, had = half(file, part);
    const answer = await fetchFile(`${target}/${key}`, { headers: { 'accept-encoding': 'identity', ...(had && { range: `bytes=${had.size}-`, 'if-range': had.etag }) } });
    // The rest of the very file it was: `if-range` gives the whole of any other, and what isn't the rest is not added to it.
    const rest = had && answer.status === 206 && answer.headers.get('etag') === had.etag && answer.headers.get('content-range')?.startsWith(`bytes ${had.size}-`) ? had.size : 0;
    if (!rest) rmSync(part, { force: true });
    if (!answer.ok || !answer.body || (answer.status === 206 && !rest)) return answer;
    const isNew = !seen.has(release); // this server's first read of it: a script may have made its folder (scripts/ops/release-file-fetch.mjs)
    seen.add(release);
    mkdirSync(dirname(file), { recursive: true });
    if (isNew) void dropOldReleases(release).catch(() => {}); // tried again with the next new release
    try {
      writeFileSync(`${file}.etag`, answer.headers.get('etag') ?? '');
      await pipeline(Readable.fromWeb(answer.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(part, { flags: rest ? 'a' : 'w' }));
      const size = statSync(part).size, said = answer.headers.get('content-length');
      if (said && !answer.headers.get('content-encoding') && Number(said) !== size - rest) throw new Error(`${basename(key)} came cut short`);
      const meta: Meta = { size, etag: answer.headers.get('etag'), type: answer.headers.get('content-type') ?? 'application/json', cache: answer.headers.get('cache-control') };
      renameSync(part, file);
      rmSync(`${file}.etag`, { force: true });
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
      try {
        const pid = readFileSync(claim, 'utf8'), gone = !running(Number(pid));
        const part = `${join(root, key)}.${pid}.part`;
        // It can't write to it any more, so what it had of the file is gone on with: a test script often ends before all of it is here.
        if (gone && existsSync(part)) renameSync(part, `${join(root, key)}.${process.pid}.part`);
        if (gone || Date.now() - statSync(claim).mtimeMs > CLAIM_MS) rmSync(claim, { force: true });
      } catch { /* no claim */ }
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
