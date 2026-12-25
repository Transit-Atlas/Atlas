/**
 * CIV-7398 point 3, study only: each saved day of the trip record against the timetable and the raw recordings.
 *   compare.ts <label> <slug> <archive dir> <timetables dir>
 * A route is missing when it has trips timetabled that day and positions recorded that day, but no run in the saved file. A day is
 * cut short when the timetable's late trips are missing far more often than its midday ones. Prints counts only: no agency or route name.
 */
import { gunzipSync } from 'node:zlib';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { parseCsv } from '../../../pipeline/parseGtfs';
import { liveArchiveClient } from '../../../shared/liveArchive';
import { tripRecordKey, type TripRecordDay } from '../../../shared/liveTripRecord';
import { DEFAULT_LIVE_ARCHIVE_BUCKET as Bucket, LIVE_TRIP_RECORD_PREFIX } from '../../../shared/rules/live';

const [label, slug, archive, feedsDir] = process.argv.slice(2);
type Row = Record<string, string>;
const csv = (dir: string, f: string) => (existsSync(join(dir, f)) ? parseCsv<Row>(readFileSync(join(dir, f), 'utf8')) : []);
/** A big file in parts: the TTC's stop times are 545 MB, more than one string can hold in Node. */
function* rowsInParts(file: string, size = 32 << 20): Generator<Row[]> {
  if (!existsSync(file)) return;
  const fd = openSync(file, 'r'), buf = Buffer.alloc(size), decoder = new StringDecoder('utf8');
  let header = '', rest = '';
  for (let n = readSync(fd, buf); n > 0; n = readSync(fd, buf)) {
    rest += decoder.write(buf.subarray(0, n));
    if (!header) { const i = rest.indexOf('\n'); if (i < 0) continue; header = rest.slice(0, i + 1); rest = rest.slice(i + 1); }
    const cut = rest.lastIndexOf('\n') + 1;
    if (cut > 0) { yield parseCsv<Row>(header + rest.slice(0, cut)); rest = rest.slice(cut); }
  }
  closeSync(fd);
  if (rest.trim()) yield parseCsv<Row>(header + rest);
}
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
interface Trip { id: string; name: string; service: string; start: number }
interface Feed { trips: Map<string, Trip>; activeOn: (d: string) => Set<string> }
function feed(dir: string): Feed {
  const names = new Map(csv(dir, 'routes.txt').map(r => [r.route_id, (r.route_short_name || r.route_id).trim()]));
  const start = new Map<string, { seq: number; t: number }>();
  for (const rows of rowsInParts(join(dir, 'stop_times.txt'))) for (const s of rows) {
    const time = s.departure_time || s.arrival_time;
    if (!time) continue;
    const seq = Number(s.stop_sequence), was = start.get(s.trip_id);
    if (!was || seq < was.seq) { const [h, m] = time.split(':').map(Number); start.set(s.trip_id, { seq, t: h * 60 + m }); }
  }
  const trips = new Map(csv(dir, 'trips.txt').map(t => [t.trip_id, { id: t.route_id, name: names.get(t.route_id) ?? t.route_id, service: t.service_id, start: start.get(t.trip_id)?.t ?? -1 }]));
  const cal = csv(dir, 'calendar.txt'), ex = csv(dir, 'calendar_dates.txt');
  return { trips, activeOn: d => {
    const k = d.replaceAll('-', ''), dow = DAYS[new Date(`${d}T12:00:00Z`).getUTCDay()];
    const on = new Set(cal.filter(c => c[dow] === '1' && c.start_date <= k && k <= c.end_date).map(c => c.service_id));
    for (const e of ex) if (e.date === k) { if (e.exception_type === '1') on.add(e.service_id); else on.delete(e.service_id); }
    return on;
  } };
}
const feeds = readdirSync(feedsDir).map(d => join(feedsDir, d)).filter(d => existsSync(join(d, 'trips.txt'))).map(feed);
const files = readdirSync(archive).map(f => /^(.+)-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f)).filter((m): m is RegExpExecArray => !!m);
const share = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : 'none due');

/** What a day's file lacks. `saved` is the file; the feed is the one that knows most of its trip numbers. */
function check(date: string, saved: TripRecordDay) {
  const ids = new Set(saved.trips.map(t => t.tripId));
  const known = (f: Feed) => [...ids].filter(i => f.trips.has(i)).length;
  const best = feeds.map(f => ({ f, n: known(f) })).sort((a, b) => b.n - a.n)[0];
  const on = best.f.activeOn(date);
  const due = [...best.f.trips].filter(([, t]) => on.has(t.service) && t.start >= 0);
  const recorded = new Set(files.filter(m => m[2] === date).map(m => m[1]));
  // The recordings name a route as the agency's live feed does: its id at most agencies, its number at the TTC.
  const routeOf = (t: Trip) => (recorded.has(t.id) ? t.id : t.name);
  const scheduled = new Set(due.map(([, t]) => routeOf(t)));
  const has = new Set([...saved.trips, ...saved.unmatched].map(t => t.route));
  const should = [...scheduled].filter(r => recorded.has(r)).sort();
  const part = (from: number, to: number) => { const p = due.filter(([, t]) => recorded.has(routeOf(t)) && t.start >= from && t.start < to); return { got: p.filter(([i]) => ids.has(i)).length, due: p.length }; };
  const midday = part(540, 900), evening = part(1140, 1380), late = part(1380, 1860);
  const cut = [evening, late].some(p => p.due >= 10 && midday.due >= 10 && p.got / p.due < 0.5 * (midday.got / midday.due));
  return { scheduled: scheduled.size, recorded: should.length, saved: has.size, missing: should.filter(r => !has.has(r)), found: should.filter(r => has.has(r)), notRecorded: scheduled.size - should.length, known: best.n, ids: ids.size, midday, evening, late, cut };
}

const client = liveArchiveClient();
if (!client) throw new Error('no read keys');
const list = await client.send(new ListObjectsV2Command({ Bucket, Prefix: `${LIVE_TRIP_RECORD_PREFIX}${slug}/` }));
const dates = (list.Contents ?? []).map(o => /(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(o.Key ?? '')?.[1]).filter((d): d is string => !!d).sort();
let bad = 0, planted = false;
for (const date of dates) {
  const o = await client.send(new GetObjectCommand({ Bucket, Key: tripRecordKey(slug, date) }));
  const raw = Buffer.from(await o.Body!.transformToByteArray());
  // The client may already have unzipped it (Content-Encoding: gzip).
  const day = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString('utf8')) as TripRecordDay;
  const c = check(date, day);
  const wrong = c.missing.length > 0 || c.cut;
  if (wrong) bad++;
  // Missing routes by their place in the day's sorted list, and how many snapshots each was in: no names in a public log.
  const lines = c.missing.map(r => `#${[...new Set(files.filter(m => m[2] === date).map(m => m[1]))].sort().indexOf(r) + 1} (${readFileSync(join(archive, `${r}-${date}.jsonl`), 'utf8').split('\n').filter(Boolean).length} snapshots)`);
  console.log(`${label} ${date}: ${c.scheduled} routes due, ${c.recorded} of them recorded, ${c.missing.length} missing from the saved day${lines.length ? `: ${lines.slice(0, 12).join(', ')}` : ''}; trip numbers in the timetable ${share(c.known, c.ids)}; due trips saved: midday ${share(c.midday.got, c.midday.due)}, evening ${share(c.evening.got, c.evening.due)}, after 11 PM ${share(c.late.got, c.late.due)}${c.cut ? ' CUT SHORT' : ''}`);
  // Once per agency: the same check on a copy with one route taken out, and on one cut off at 7 PM, must find both.
  if (!planted && c.found.length > 0 && c.midday.got >= 10) {
    planted = true;
    const route = c.found[0], f = feeds.map(x => ({ x, n: day.trips.filter(t => x.trips.has(t.tripId)).length })).sort((a, b) => b.n - a.n)[0].x;
    const less = check(date, { ...day, trips: day.trips.filter(t => t.route !== route), unmatched: day.unmatched.filter(t => t.route !== route) });
    const half = check(date, { ...day, trips: day.trips.filter(t => (f.trips.get(t.tripId)?.start ?? 0) < 1140) });
    console.log(`${label}: planted mistakes: a route taken out is ${less.missing.includes(route) ? 'found' : 'NOT FOUND'}; a day cut at 7 PM is ${half.cut ? 'found' : 'NOT FOUND'}`);
  }
}
console.log(`${label}: ${dates.length} saved days read, ${bad} to look at${planted ? '' : '; the planted mistakes could not be tried'}`);
