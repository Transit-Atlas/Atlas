// Study CIV-6270: saves one agency's archived live timetable and the one served now, for cmp.py.
import { readFileSync, writeFileSync } from 'node:fs';
import { peekFeedDates } from '../pipeline/feedDates.js';
import { r2GetArchiveBuffer } from '../pipeline/r2.js';
const [slug, dir] = process.argv.slice(2);
const agency = JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8'));
const old = await r2GetArchiveBuffer(`gtfs/archive/${slug}/${agency.lastRawArchiveKey}.zip`);
if (!old) throw new Error('no archived live file');
const res = await fetch(agency.feedUrl, { headers: { 'User-Agent': 'atlas-frequency-map/1.0' } });
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const now = Buffer.from(await res.arrayBuffer());
writeFileSync(`${dir}/old.zip`, old); writeFileSync(`${dir}/new.zip`, now);
for (const [k, b] of [['old', old], ['new', now]] as const) { const d = await peekFeedDates(b); console.log(`RESULT extra: ${k} runs ${d.feedStart} to ${d.feedExpiry}`); }
