// Study CIV-6270: finds the real kept copy on its own (every archived zip read, not the refresh's own pick), and reads the Mobility Database's file.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { peekFeedDates } from '../pipeline/feedDates.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../pipeline/r2.js';
const [slug, out, label] = process.argv.slice(2);
const agency = JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8'));
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const routes = async (b: Buffer) => {
  const zip = await JSZip.loadAsync(b);
  const f = zip.file(/(^|\/)routes\.txt$/)[0];
  return f ? (await f.async('text')).trim().split('\n').length - 1 : 0;
};
const found: Array<{ key: string; buf: Buffer; at: number }> = [];
const seen: Array<{ at: number; line: string }> = [];
const digests = new Set<string>();
for (const o of await r2ListArchiveObjects(`gtfs/archive/${slug}/`)) {
  if (!o.key.endsWith('.zip')) continue;
  const buf = await r2GetArchiveBuffer(o.key);
  if (!buf) continue;
  const p = await peekFeedDates(buf, agency.excludeRouteShortNames);
  digests.add(digest(buf));
  seen.push({ at: o.lastModified?.getTime() ?? 0, line: `uploaded ${o.lastModified?.toISOString().slice(0, 10)} runs ${p.feedStart} to ${p.feedExpiry} (${digest(buf)})` });
  if (p.feedStart === agency.heldFeedStart) found.push({ key: o.key, buf, at: o.lastModified?.getTime() ?? 0 });
}
found.sort((a, b) => b.at - a.at);
for (const x of seen.sort((a, b) => b.at - a.at).slice(0, 4)) console.log(`RESULT ${label}: archived: ${x.line}`);
try {
  const res = await fetch(agency.feedUrl, { headers: { 'User-Agent': 'atlas-frequency-map/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const now = Buffer.from(await res.arrayBuffer());
  const p = await peekFeedDates(now, agency.excludeRouteShortNames);
  console.log(`RESULT ${label}: the agency serves now: runs ${p.feedStart} to ${p.feedExpiry} (${digest(now)}), ${digests.has(digest(now)) ? 'archived' : 'NOT archived'}`);
} catch (e) { console.log(`RESULT ${label}: the agency's file could not be read (${e instanceof Error ? e.message : e})`); }
if (!found.length) { console.log(`RESULT ${label}: NO kept copy starts ${agency.heldFeedStart}`); process.exit(1); }
const kept = found[0];
writeFileSync(out, kept.buf);
const d = await peekFeedDates(kept.buf, agency.excludeRouteShortNames);
console.log(`RESULT ${label}: kept copy ${digest(kept.buf)} runs ${d.feedStart} to ${d.feedExpiry}, ${await routes(kept.buf)} routes in the file; copies with that start: ${found.length}`);
const mdb = agency.mdbFeedUrl as string | null;
if (mdb?.includes('mobilitydatabase.org')) {
  try {
    const res = await fetch(mdb);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const m = await peekFeedDates(buf, agency.excludeRouteShortNames);
    console.log(`RESULT ${label}: Mobility Database file ${digest(buf)} runs ${m.feedStart} to ${m.feedExpiry}; ${digest(buf) === digest(kept.buf) ? 'the same file as the kept copy' : m.feedStart === d.feedStart ? 'same start, another file' : 'NOT the new timetable'}`);
  } catch (e) { console.log(`RESULT ${label}: Mobility Database file could not be read (${e instanceof Error ? e.message : e})`); }
} else console.log(`RESULT ${label}: no Mobility Database backup (${mdb ? 'its backup address is the agency server itself' : 'none set'})`);
