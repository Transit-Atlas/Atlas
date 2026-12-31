// CIV-7778: loaded before a Node script on this Mac (_tools/run-heavy.sh, node --import). A read of a release's agency file is
// answered from the folder the dev server keeps them in (scripts/devReleaseFiles.ts, CIV-7770), and what is missing is added to it.
// Only those files: their name holds the release's id and nothing rewrites them. The live pointer, timetables, MCP files, tiles and
// anything asked for in part go to storage as before. Only a throwaway script (in a tmp folder, or saved in _keep/handoff) gets the copy: none of the
// repo's own does, so whatever checks what is live, or publishes or verifies a release, reads storage.
// ATLAS_RELEASE_FILES=off reads everything from storage.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const FILE = /^https:\/\/data\.transitatlas\.fyi\/(atlas\/releases\/release-[a-z0-9]+\/agencies\/[a-z0-9][\w-]*\.json)(?:\?[^#]*)?$/;
const MAY = /\/(?:tmp|_keep\/handoff)\//;
/** And not a throwaway one named for such a check. */
const CHECKS = /publish|verify|uptime|live-check|check-live|smoke|rollback|prune/i;
const script = process.argv[1] ? resolve(process.argv[1]) : '';
/** Its path inside its own checkout, so a repo script stays one when the whole checkout sits under /tmp; the full path outside any. */
function ownPath() {
  for (let dir = dirname(script); dir !== dirname(dir); dir = dirname(dir)) if (existsSync(join(dir, '.git'))) return script.slice(dir.length);
  return script;
}
/** Disk left free, as the dev server leaves it. */
const KEEP_FREE = 20e9;
const setting = process.env.ATLAS_RELEASE_FILES ?? '';
const root = setting || join(homedir(), 'Library/Caches/atlas-release-files');
const md5Of = etag => /^(?:W\/)?"([0-9a-f]{32})"$/.exec(etag ?? '')?.[1];
const hash = bytes => createHash('md5').update(bytes).digest('hex');

function kept(file) {
  try {
    const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')), bytes = readFileSync(file);
    return bytes.length === meta.size && hash(bytes) === md5Of(meta.etag) ? { bytes, meta } : null;
  } catch { return null; }
}
function keep(file, bytes, meta) {
  const part = `${file}.${process.pid}.part`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    const { bavail, bsize } = statfsSync(root);
    if (bavail * bsize < KEEP_FREE) return;
    writeFileSync(part, bytes);
    renameSync(part, file);
    writeFileSync(`${file}.meta`, JSON.stringify(meta));
  } catch { rmSync(part, { force: true }); }
}
const answer = ({ bytes, meta }) => new Response(bytes, { headers: { 'content-type': meta.type, 'content-length': String(bytes.length), etag: meta.etag, ...(meta.cache && { 'cache-control': meta.cache }) } });

if (setting !== 'off' && script && MAY.test(ownPath()) && !script.includes('/node_modules/') && !CHECKS.test(basename(script))) {
  const real = globalThis.fetch, asking = new Map();
  let answered = 0;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request, key = FILE.exec(request ? input.url : String(input))?.[1];
    const headers = new Headers(init?.headers ?? (request ? input.headers : undefined));
    if (!key || (init?.method ?? (request ? input.method : 'GET')).toUpperCase() !== 'GET' || ['range', 'if-none-match', 'if-modified-since'].some(h => headers.has(h))) return real(input, init);
    const file = join(root, key), have = kept(file);
    if (have) { answered++; return answer(have); }
    // One with a signal of its own doesn't wait for another's read, which may outlast its time limit.
    if (asking.has(key) && (init?.signal ?? (request ? input.signal : null))) return real(input, init);
    if (asking.has(key)) { const got = await asking.get(key); if (got) { answered++; return answer(got); } return real(input, init); }
    let done;
    asking.set(key, new Promise(resolve => { done = resolve; }));
    let got = null;
    try {
      // Sent compressed, its ETag is marked weak but is still the MD5 of the file as stored, which is what is hashed here.
      const sent = await real(input, init);
      if (!sent.ok) return sent;
      const bytes = Buffer.from(await sent.clone().arrayBuffer()), etag = sent.headers.get('etag');
      if (hash(bytes) === md5Of(etag)) {
        got = { bytes, meta: { size: bytes.length, etag, type: sent.headers.get('content-type') ?? 'application/json', cache: sent.headers.get('cache-control') } };
        keep(file, bytes, got.meta);
      }
      return sent;
    } finally { done(got); asking.delete(key); }
  };
  process.on('exit', () => { if (answered) console.error(`${answered} agency files came from this Mac's copy, not storage. To read storage: run-heavy.sh ATLAS_RELEASE_FILES=off <command>`); });
}
