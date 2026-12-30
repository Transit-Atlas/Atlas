/**
 * CIV-7818: counts what a script asks of our Cloudflare storage, so every paid read has a name. It watches Node's own request events,
 * so it counts every request of a script it is loaded in. Whatever reads storage imports it (the countReads-7818
 * test finds one that doesn't), and _tools/run-heavy.sh loads it into any script on the Mac, a scratch one too (NODE_OPTIONS=--import). Counts and kinds of file only, never a file's name: a cloud job's log is public.
 *
 * Each run adds lines to ATLAS_READS_LOG (/tmp/atlas-reads.jsonl) and says its total by kind when it ends: on stderr, or in a
 * GitHub job straight in the step's log, since many steps send a script's output to a file nobody sees.
 * `node shared/count-reads.mjs [day]` prints a day's readers, largest first.
 */
import { appendFileSync, existsSync, readFileSync, writeSync } from 'node:fs';
import { subscribe } from 'node:diagnostics_channel';
import { basename } from 'node:path';

const STORAGE = '.r2.cloudflarestorage.com';
/** Our storage's public addresses, main and beta, read out of the one file that defines them: this loads before any script, so it imports nothing of ours. */
const PUBLIC = (() => {
  try { return [...readFileSync(new URL('./rules/paths.ts', import.meta.url), 'utf8').matchAll(/^export const DEFAULT_(BETA_)?R2_PUBLIC_URL = 'https:\/\/([^'/]+)'/gm)].map(m => m[2]); } catch { return []; }
})();
/** A killed script loses at most this much of its count. */
const SAVE_MS = 20_000;
const logFile = () => process.env.ATLAS_READS_LOG || '/tmp/atlas-reads.jsonl';

/** What a file is, from its key, naming no agency. */
export function kindOf(key) {
  if (/^atlas\/releases\/[^/]+\/mcp\//.test(key)) return 'MCP files';
  if (key.endsWith('.pmtiles')) return 'map tiles';
  if (/-timetable\.json$/.test(key)) return 'timetables';
  if (/^atlas\/releases\/[^/]+\/agencies\//.test(key)) return 'agency files';
  if (/\.zip$/.test(key)) return 'timetable zips';
  if (/(^|\/)(history|trip-duration)\//.test(key)) return 'History';
  if (key === 'atlas/release.json') return 'release pointer';
  if (/^atlas\/[^/]+\.json$/.test(key)) return 'working copies';
  return 'other';
}

/** One request as storage bills it: { bucket, op: 'read' | 'write' | 'list', kind }, or null when it isn't ours or is free. */
export function billed(method, host, path) {
  const name = String(host ?? '').replace(/:\d+$/, ''), pub = PUBLIC.includes(name);
  if (!pub && !name.endsWith(STORAGE)) return null;
  // Joined, not resolved: a path that starts with // would be taken for another site's address.
  const url = new URL(`https://x${/^\//.test(path) ? '' : '/'}${path ?? ''}`), key = url.pathname.slice(1);
  if (pub) return method === 'GET' || method === 'HEAD' ? { bucket: 'public address', op: 'read', kind: kindOf(key) } : null;
  // <bucket>.<account>.r2… or <account>.r2…/<bucket>/<key>.
  const before = name.slice(0, -STORAGE.length).split('.'), inHost = before.length > 1;
  const bucket = inHost ? before[0] : key.split('/')[0], file = inHost ? key : key.split('/').slice(1).join('/');
  if (method === 'DELETE') return null;
  if (method === 'PUT' || method === 'POST') return url.searchParams.has('delete') ? null : { bucket, op: 'write', kind: kindOf(file) };
  if (!file) return { bucket, op: 'list', kind: 'listings' };
  return { bucket, op: 'read', kind: kindOf(file) };
}

/** Whether Cloudflare answered from its own copy, which reads no storage. `headers` is undici's flat list. */
export function fromCopy(headers) {
  for (let i = 0; i + 1 < (headers?.length ?? 0); i += 2) if (String(headers[i]).toLowerCase() === 'cf-cache-status') return String(headers[i + 1]).toUpperCase() === 'HIT';
  return false;
}

/** The script that is running, without its folder: npx and tsx name the file they were given. */
const scriptName = () => basename(process.argv[1] ?? 'node');

const say = n => n.toLocaleString('en-US');
/** The one line a run ends with; null when it asked storage for nothing billed. `ops` is each op's count, `kinds` the reads' by kind. */
export function endLine(script, ops, kinds) {
  if (!ops.read && !ops.write && !ops.list) return null;
  const by = Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${say(n)}`).join(', ');
  return `Storage reads by ${script}: ${say(ops.read)}${by ? ` (${by})` : ''}; ${say(ops.write)} writes, ${say(ops.list)} lists`;
}

/** The day's lines added up by script and folder, largest first. */
export function readers(lines, day) {
  const by = new Map();
  for (const line of lines) {
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (!String(r.at).startsWith(day)) continue;
    const key = `${r.script}\t${r.dir}`, to = by.get(key) ?? { script: r.script, dir: r.dir, read: 0, write: 0, list: 0, kinds: {} };
    for (const c of r.counts) { to[c.op] += c.n; if (c.op === 'read') to.kinds[c.kind] = (to.kinds[c.kind] ?? 0) + c.n; }
    by.set(key, to);
  }
  return [...by.values()].sort((a, b) => b.read - a.read);
}

/** A process's name and parent, on Linux. The name is in brackets and may hold anything, so it ends at the last one. */
const procStat = pid => { const s = readFileSync(`/proc/${pid}/stat`, 'utf8'), end = s.lastIndexOf(')'); return { name: s.slice(s.indexOf('(') + 1, end), parent: Number(s.slice(end + 2).split(' ')[1]) }; };
/** The shell GitHub's runner started for this step, whose output is the step's log; null when there is none above `pid`. */
export function stepShell(pid, stat = procStat) {
  for (let at = stat(pid); at.parent > 1; pid = at.parent, at = stat(pid)) if (stat(at.parent).name.startsWith('Runner.Worker')) return pid;
  return null;
}
function tell(line) {
  if (process.env.GITHUB_ACTIONS) try {
    const shell = stepShell(process.pid);
    if (shell) { appendFileSync(`/proc/${shell}/fd/1`, `${line}\n`); return; }
  } catch { /* on stderr instead */ }
  try { writeSync(2, `${line}\n`); } catch { /* a count never stops the script it counts */ }
}

function watch() {
  const counts = new Map(), ops = { read: 0, write: 0, list: 0 }, kinds = {};
  const add = (method, host, path) => {
    let hit = null;
    try { hit = billed(method, host, path); } catch { /* an address it can't read never stops the script it counts */ }
    if (!hit) return;
    const key = JSON.stringify([hit.bucket, hit.op, hit.kind]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    ops[hit.op]++;
    if (hit.op === 'read') kinds[hit.kind] = (kinds[hit.kind] ?? 0) + 1;
  };
  // A request over http or https (the S3 client's), as it goes out.
  subscribe('http.client.request.start', ({ request }) => add(request.method, request.host ?? request.getHeader?.('host'), request.path));
  // fetch: counted on its answer. One Cloudflare gave from its own copy, or refused (as it does GitHub's machines), reads no storage.
  subscribe('undici:request:headers', ({ request, response }) => { if (!fromCopy(response.headers) && response.statusCode !== 401 && response.statusCode !== 403) add(request.method, String(request.origin).replace(/^https?:\/\//, ''), request.path); });
  const save = () => {
    if (!counts.size) return;
    const line = { at: new Date().toISOString(), script: scriptName(), dir: basename(process.cwd()), counts: [...counts].map(([k, n]) => { const [bucket, op, kind] = JSON.parse(k); return { bucket, op, kind, n }; }) };
    counts.clear();
    try { appendFileSync(logFile(), `${JSON.stringify(line)}\n`); } catch { /* a count never stops the script it counts */ }
  };
  setInterval(save, SAVE_MS).unref();
  process.on('exit', () => { save(); const line = endLine(scriptName(), ops, kinds); if (line) tell(line); });
}

if (scriptName() === 'count-reads.mjs') {
  const day = process.argv[2] ?? new Date().toISOString().slice(0, 10);
  const list = readers(existsSync(logFile()) ? readFileSync(logFile(), 'utf8').split('\n').filter(Boolean) : [], day);
  console.log(`Storage reads counted on this machine, ${day} (UTC): ${list.reduce((s, r) => s + r.read, 0).toLocaleString('en-US')}`);
  for (const r of list) console.log(`${String(r.read).padStart(8)}  ${r.script} (${r.dir})  ${Object.entries(r.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}${r.write || r.list ? `; ${r.write} writes, ${r.list} listings` : ''}`);
} else if (!process.env.VITEST && !globalThis[Symbol.for('atlas.countReads')]) {
  globalThis[Symbol.for('atlas.countReads')] = true;
  watch();
}
