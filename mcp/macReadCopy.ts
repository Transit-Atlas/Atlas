/**
 * CIV-7818: a script that reads the hosted split MCP files (currentRelease.ts) keeps what it reads on this Mac, so one started
 * twenty times reads a file from storage once. Every read is billed, and Studio's scripts made about 73,000 on December 28.
 *
 * The daily deploy rewrites a live release's files at the same addresses, so a copy belongs to one build of the release (the
 * manifest's build time, which goes up last): a rebuild starts an empty copy. Without a build time nothing is kept, nor in a build's
 * first minutes, when Cloudflare can still hand out the file from before it. A Mac only:
 * the hosted Worker never imports this, and a cloud job reads as before. `ATLAS_RELEASE_FILES=off` reads everything from storage.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statfsSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Disk left free: with less, nothing more is kept. */
const KEEP_FREE = 20e9;
/** Nothing is kept until a build is this old: Cloudflare hands out a file for up to 5 minutes after it was replaced. */
const SETTLED_MS = 15 * 60_000;
/** A build's copy unused this long is dropped. */
const UNUSED_MS = 2 * 24 * 60 * 60_000;
const ROOT = join(homedir(), 'Library/Caches/atlas-mcp-files');
const sha1 = (text: string) => createHash('sha1').update(text).digest('hex');

/** `get`, answering from this Mac's copy of the build once a file is in it. Anything the copy can't do is read from storage. */
export function keptOnMac(base: string, builtAt: string | undefined, get: typeof fetch, { root = ROOT, isMac = process.platform === 'darwin' && !process.env.CI, off = process.env.ATLAS_RELEASE_FILES === 'off', now = Date.now(), room = () => { const { bavail, bsize } = statfsSync(root); return bavail * bsize; } }: {
  root?: string; isMac?: boolean; off?: boolean; now?: number; room?(): number;
} = {}): typeof fetch {
  if (!isMac || off || !builtAt || !(now - Date.parse(builtAt) > SETTLED_MS)) return get;
  const name = sha1(`${base} ${builtAt}`), folder = join(root, name);
  try {
    mkdirSync(folder, { recursive: true });
    utimesSync(folder, now / 1000, now / 1000);
    for (const old of readdirSync(root)) if (old !== name && now - statSync(join(root, old)).mtimeMs > UNUSED_MS) rmSync(join(root, old), { recursive: true, force: true });
    if (room() < KEEP_FREE) return get;
  } catch { return get; }

  const keep = (file: string, body: Uint8Array) => {
    // Under another name first: a script stopped halfway leaves no short file behind.
    const part = `${file}.${process.pid}.part`;
    try { writeFileSync(part, body); renameSync(part, file); } catch { rmSync(part, { force: true }); }
  };
  return async (input, init) => {
    const range = new Headers(init?.headers).get('range') ?? '', file = join(folder, sha1(`${String(input)} ${range}`)), missing = `${file}.404`;
    try {
      if (existsSync(file)) return new Response(new Uint8Array(readFileSync(file)), { status: range ? 206 : 200 });
      if (existsSync(missing)) return new Response('', { status: 404 });
    } catch { /* read from storage */ }
    const res = await get(input, init);
    if (res.status === 404) keep(missing, new Uint8Array());
    // A part is kept only as a part: a server that ignores Range sends the whole file (200).
    if (res.status !== (range ? 206 : 200)) return res;
    const body = new Uint8Array(await res.arrayBuffer());
    keep(file, body);
    return new Response(body, { status: res.status });
  };
}
