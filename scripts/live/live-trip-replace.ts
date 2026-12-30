/**
 * CIV-7398 (Ryan, 2026-12-28, "1 and next"): the days of the trip record saved before Live timed a trip from when its bus leaves
 * (CIV-7262) are built again and replace the saved ones, once. live-trip-replace.yml runs it for one agency at a time, named by its
 * place in the list, because the log is public: counts only.
 *
 *   days <n>                                  "<slug> <first day> <last day> <days>" of the agency's days saved before SAVED_BEFORE, for the shell only
 *   compare <n> --new <dir>                   each saved day beside the new one, and the agency's code for `replace`. Writes nothing.
 *   copy <n>                                  copies each of those saved files to COPIES_PREFIX and checks every copy
 *   replace <n> --new <dir> --code <code> [--smaller <n>:<day>,...]
 *                                             replaces them, only when the new days are the compared ones (the code), every saved file has
 *                                             its checked copy, and each day that would lose a trip is named in --smaller
 *   restore <n>                               puts the copies back
 *
 * Nothing here deletes. A replaced day is newer than SAVED_BEFORE and isn't its copy, so a second run leaves it alone.
 */
import '../../shared/count-reads.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CopyObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { LIVE_ARCHIVE_SLUGS, RECORDER_SLUGS } from '../../shared/liveAccess';
import { liveArchiveClient } from '../../shared/liveArchive';
import { tripRecordKey, type TripRecordDay, type TripRecordTrip } from '../../shared/liveTripRecord';
import { DEFAULT_LIVE_ARCHIVE_BUCKET as Bucket, LIVE_TRIP_RECORD_IN_REPORT_REFRESH, LIVE_TRIP_RECORD_PREFIX } from '../../shared/rules/live';

/** When CIV-7262 reached main. Saving was paused from December 25 until then, so every day saved earlier has the old start times. */
export const SAVED_BEFORE = Date.parse('2026-12-30T00:00:00Z');
/** Outside trips/, so nothing that reads the trip record sees a copy. */
export const COPIES_PREFIX = 'trips-before-civ-7398/';
const copyKey = (key: string) => COPIES_PREFIX + key.slice(LIVE_TRIP_RECORD_PREFIX.length);

export interface Saved { key: string; etag: string; at: number }
export interface Store {
  list(prefix: string): Promise<Saved[]>;
  etag(key: string): Promise<string | null>;
  get(key: string): Promise<Uint8Array>;
  copy(from: string, to: string): Promise<void>;
  /** Replaces the key only while it still holds `was`. */
  put(key: string, body: Uint8Array, was: string): Promise<void>;
}

const notFound = (e: unknown) => (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404;
export function s3Store(client: S3Client): Store {
  return {
    async list(Prefix) {
      const r = await client.send(new ListObjectsV2Command({ Bucket, Prefix }));
      if (r.IsTruncated) throw new Error('more than 1,000 saved days');
      return (r.Contents ?? []).map(o => ({ key: o.Key!, etag: o.ETag!, at: o.LastModified!.getTime() }));
    },
    async etag(Key) { try { return (await client.send(new HeadObjectCommand({ Bucket, Key }))).ETag ?? null; } catch (e) { if (notFound(e)) return null; throw e; } },
    async get(Key) { return (await client.send(new GetObjectCommand({ Bucket, Key }))).Body!.transformToByteArray(); },
    async copy(from, Key) { await client.send(new CopyObjectCommand({ Bucket, Key, CopySource: `${Bucket}/${from}` })); },
    async put(Key, Body, IfMatch) { await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: 'application/json', ContentEncoding: 'gzip', IfMatch })); },
  };
}

const text = (b: Uint8Array) => (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : Buffer.from(b)).toString('utf8');
const parse = (b: Uint8Array) => JSON.parse(text(b)) as TripRecordDay;
const md5 = (b: Uint8Array) => createHash('md5').update(b).digest('hex');
const sameTag = (etag: string | null, other: string) => etag != null && etag.replaceAll('"', '') === other.replaceAll('"', '');
const dayOf = (key: string) => /(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(key)?.[1] ?? '';

export const agencies = (): string[] => [...new Set([...LIVE_TRIP_RECORD_IN_REPORT_REFRESH, ...RECORDER_SLUGS])].filter(s => LIVE_ARCHIVE_SLUGS.includes(s));

/** The agency's saved days with the old start times, oldest first. A day put back from its copy is one again, though its file is newer. */
export async function oldDays(store: Store, slug: string): Promise<(Saved & { date: string })[]> {
  const copies = new Map((await store.list(`${COPIES_PREFIX}${slug}/`)).map(c => [c.key, c.etag]));
  return (await store.list(`${LIVE_TRIP_RECORD_PREFIX}${slug}/`)).map(o => ({ ...o, date: dayOf(o.key) }))
    .filter(o => o.date && (o.at < SAVED_BEFORE || sameTag(o.etag, copies.get(copyKey(o.key)) ?? ''))).sort((a, b) => (a.date < b.date ? -1 : 1));
}

function newDays(dir: string, slug: string): Map<string, TripRecordDay> {
  const at = resolve(dir, LIVE_TRIP_RECORD_PREFIX, slug);
  return new Map(readdirSync(at).filter(f => dayOf(f)).sort().map(f => [dayOf(f), parse(readFileSync(join(at, f)))] as const));
}

/** Changes when anything in the days to be written does. */
export const codeOf = (days: ReadonlyMap<string, TripRecordDay>, dates: readonly string[]): string =>
  createHash('sha256').update(JSON.stringify([...dates].sort().map(d => [d, days.get(d) ?? null]))).digest('hex').slice(0, 12);

const tripsBy = (trips: readonly TripRecordTrip[], key: (t: TripRecordTrip) => string) => {
  const m = new Map<string, TripRecordTrip[]>();
  for (const t of trips) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return m;
};
const stopTimes = (d: TripRecordDay) => d.trips.flatMap(t => t.stops).length;
const middle = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const reached = (t: TripRecordTrip) => [t.stops[0]?.[1] ?? 0, t.stops.at(-1)?.[1] ?? 0];

/** How many of a run's calls, stop by stop, the new run hasn't got. */
function stopsLost(t: TripRecordTrip, n: TripRecordTrip): number {
  const left = new Map<string, number>();
  for (const [stop] of n.stops) left.set(stop, (left.get(stop) ?? 0) + 1);
  return t.stops.filter(([stop]) => { const has = left.get(stop) ?? 0; left.set(stop, has - 1); return has <= 0; }).length;
}

/** Each saved run of one trip with its new one: same bus first, then the nearest start. A trip nearly always has one run. */
function ownRuns(was: readonly TripRecordTrip[], now: readonly TripRecordTrip[]): [TripRecordTrip, TripRecordTrip][] {
  const far = ([t, n]: readonly [TripRecordTrip, TripRecordTrip]) => (t.vehicleId === n.vehicleId ? 0 : 1e9) + Math.abs(reached(t)[0] - reached(n)[0]);
  const used = new Set<TripRecordTrip>(), out: [TripRecordTrip, TripRecordTrip][] = [];
  for (const [t, n] of was.flatMap(t => now.map(n => [t, n] as const)).sort((x, y) => far(x) - far(y))) {
    if (used.has(t) || used.has(n)) continue;
    used.add(t).add(n);
    out.push([t, n]);
  }
  return out;
}

/** One day before and after. `smaller`: anything it had is gone (a trip, a stop of a trip, its bus number, all or part of a run without a timetable trip), whatever was added. Routes are named by their place in the day's own list, never by number: the log is public. */
export function compareDay(was: TripRecordDay, now: TripRecordDay, others: ReadonlyMap<string, TripRecordDay> = new Map()) {
  const id = (t: { route: string; tripId: string }) => `${t.route}|${t.tripId}`;
  const a = tripsBy(was.trips, id), b = tripsBy(now.trips, id);
  const ra = tripsBy(was.trips, t => t.route), rb = tripsBy(now.trips, t => t.route);
  const place = new Map([...new Set([...was.trips, ...was.unmatched, ...now.trips, ...now.unmatched].map(t => t.route))].sort().map((r, i) => [r, i + 1]));
  const routes = [...new Set([...ra.keys(), ...rb.keys()])];
  const count = (m: Map<string, TripRecordTrip[]>, k: string) => m.get(k)?.length ?? 0;
  const gone = [...a].flatMap(([k, ts]) => ts.slice(count(b, k)));
  // Every run of a trip is held against its own new run, so one's gain never hides another's loss.
  let shorter = 0, lost = 0, busGone = 0, runsShorter = 0;
  for (const [k, ts] of a) for (const [t, n] of ownRuns(ts, b.get(k) ?? [])) {
    const missing = stopsLost(t, n);
    if (missing > 0) { shorter++; lost += missing; }
    if (t.vehicleId != null && n.vehicleId == null) busGone++;
  }
  // A run without a timetable trip is kept as one, or as a trip it was found to be: counted by id, past the trips already gone.
  const tally = (runs: readonly { route: string; tripId: string }[]) => { const m = new Map<string, number>(); for (const r of runs) m.set(id(r), (m.get(id(r)) ?? 0) + 1); return m; };
  const before = tally([...was.trips, ...was.unmatched]), after = tally([...now.trips, ...now.unmatched]);
  let runsGone = 0;
  for (const [k, n] of tally(was.unmatched)) runsGone += Math.min(n, Math.max(0, before.get(k)! - (after.get(k) ?? 0) - Math.max(0, count(a, k) - count(b, k))));
  const seen = (runs: TripRecordDay['unmatched']) => { const m = new Map<string, number>(); for (const r of runs) m.set(id(r), (m.get(id(r)) ?? 0) + r.lastT - r.firstT); return m; };
  const span = seen(now.unmatched);
  for (const [k, secs] of seen(was.unmatched)) if (span.has(k) && span.get(k)! < secs) runsShorter++;
  const unmatched = new Set(now.unmatched.map(id)), elsewhere = new Set([...others].filter(([d]) => d !== was.date).flatMap(([, d]) => d.trips.map(id)));
  const buses = tripsBy(now.trips, t => t.vehicleId ?? '');
  const why = { otherDay: 0, noTimetableTrip: 0, secondCopy: 0, busOnOtherTrip: 0, notFound: 0, shortNotFound: 0 };
  for (const t of gone) {
    const [from, to] = reached(t);
    if (b.has(id(t))) why.secondCopy++;
    else if (unmatched.has(id(t))) why.noTimetableTrip++;
    else if (elsewhere.has(id(t))) why.otherDay++;
    else if (t.vehicleId && (buses.get(t.vehicleId) ?? []).some(o => reached(o)[0] < to && reached(o)[1] > from)) why.busOnOtherTrip++;
    else { why.notFound++; if (t.stops.length < 3) why.shortNotFound++; }
  }
  const moved = [...a].flatMap(([k, [t]]) => { const n = b.get(k)?.[0]; return n && t.stops[0]?.[0] === n.stops[0]?.[0] ? [n.stops[0][1] - t.stops[0][1]] : []; }).filter(s => s !== 0);
  const fewer = routes.map(r => ({ place: place.get(r)!, by: count(ra, r) - count(rb, r) })).filter(r => r.by > 0);
  return {
    trips: [was.trips.length, now.trips.length], added: [...b].flatMap(([k, ts]) => ts.slice(count(a, k))).length, gone: gone.length, why,
    stopTimes: [stopTimes(was), stopTimes(now)], unmatched: [was.unmatched.length, now.unmatched.length],
    routes: [ra.size, rb.size], routesAdded: [...rb.keys()].filter(r => !ra.has(r)).length, routesGone: [...ra.keys()].filter(r => !rb.has(r)).length,
    routesChanged: routes.filter(r => JSON.stringify(ra.get(r)) !== JSON.stringify(rb.get(r))).length, fewer,
    startsMoved: moved.length, startsLater: moved.filter(s => s > 0).length, middleMove: middle(moved),
    shorter, stopTimesLost: lost, busGone, runsGone, runsShorter,
    aside: now.routesSetAside?.length ?? 0, smaller: gone.length + shorter + busGone + runsGone + runsShorter > 0,
  };
}

const line = (c: ReturnType<typeof compareDay>) => {
  const w = c.why;
  return `trips ${c.trips.join(' -> ')} (${c.added} added, ${c.gone} gone${c.gone ? `: ${w.secondCopy} were a second run of a trip kept, ${w.noTimetableTrip} now without a timetable trip, ${w.otherDay} on another day, ${w.busOnOtherTrip} whose bus is on another trip, ${w.notFound} not found, ${w.shortNotFound} of those with under 3 stops` : ''}); `
    + `stop times ${c.stopTimes.join(' -> ')}; ${c.shorter} trips kept lost ${c.stopTimesLost} of them, ${c.busGone} lost their bus number; without a timetable trip ${c.unmatched.join(' -> ')}, ${c.runsGone} gone, ${c.runsShorter} shorter; routes ${c.routes.join(' -> ')} (${c.routesAdded} added, ${c.routesGone} gone, ${c.routesChanged} changed); `
    + `starts moved ${c.startsMoved}, ${c.startsLater} later, middle ${c.middleMove} s${c.aside ? `; ${c.aside} routes set aside` : ''}${c.smaller ? `; SMALLER${c.fewer.length ? `: ${c.fewer.map(r => `#${r.place} -${r.by}`).join(', ')}` : ''}` : ''}`;
};

type Say = (line: string) => void;

const TARGETS: { date: string; tripId: string; vehicleId: string | null; at: number; stop: string; kind: string }[] = [];
/** Study only: where each thing a day lost went. Counts, clock times and places in a trip; no names or ids. */
export function traceLosses(was: TripRecordDay, now: TripRecordDay, all: ReadonlyMap<string, TripRecordDay>): string[] {
  const id = (t: { route: string; tripId: string }) => `${t.route}|${t.tripId}`, out: string[] = [];
  const clock = (t: number) => new Date(t * 1000).toLocaleString('en-CA', { hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const a = tripsBy(was.trips, id), b = tripsBy(now.trips, id), kinds = new Map<string, number>();
  const add = (k: string) => kinds.set(k, (kinds.get(k) ?? 0) + 1);
  const elsewhere = [...all].filter(([d]) => d !== was.date);
  // Is a lost stop one the new day's timetable no longer gives this route at all, or one it still gives other trips?
  const served = new Set(now.trips.flatMap(o => o.stops.map(x => `${o.route}|${x[0]}`))), servedAtAll = new Set(now.trips.flatMap(o => o.stops.map(x => x[0])));
  const lostStops = new Map<string, number>();
  for (const [k, ts] of a) {
    const pairs = ownRuns(ts, b.get(k) ?? []);
    for (const [t, n] of pairs) {
      const lost = stopsLost(t, n), gained = stopsLost(n, t);
      if (!lost) continue;
      const has = new Set(n.stops.map(s => s[0])), at = t.stops.map((s, i) => (has.has(s[0]) ? -1 : i)).filter(i => i >= 0);
      const where = at.every(i => i === t.stops.length - 1) ? 'its last' : at.every(i => i === 0) ? 'its first' : at.length ? 'inside' : 'a second call';
      const timed = at.map(i => t.stops[i][1]), near = timed.length && n.stops.some(s => !t.stops.some(x => x[0] === s[0]) && timed.some(x => Math.abs(x - s[1]) < 120));
      if (gained === 0) for (const i of at) {
        const stop = `${t.route}|${t.stops[i][0]}`; lostStops.set(stop, (lostStops.get(stop) ?? 0) + 1);
        add(`lost stop with nothing gained: ${served.has(stop) ? 'other trips on its route still have it' : servedAtAll.has(t.stops[i][0]) ? 'only other routes still have it' : 'no trip that day has it any more'}, ${n.stops[0]?.[1] === t.stops[at[0] === 0 ? 1 : 0]?.[1] ? 'the times beside it unchanged' : 'the times beside it moved too'}`);
        const [, when, late] = t.stops[i], after = t.stops.filter(x => x[1] > when).sort((x, y) => x[1] - y[1])[0], before = t.stops.filter(x => x[1] < when).length;
        const gap = after ? after[1] - when : -1, band = (x: number) => (x < -600 ? 'over 10 min early' : x < -120 ? '2-10 min early' : x <= 300 ? 'about on time' : 'over 5 min late');
        add(`lost stop with nothing gained: ${before ? 'not first in time' : 'first in time'}, ${after ? `the next stop ${gap > 600 ? 'over 10 min' : gap > 300 ? '5-10 min' : 'under 5 min'} later and ${band(after[2])}` : 'nothing after it'}; the lost one was ${band(late)}; the trip keeps ${n.stops.length} of ${t.stops.length > 5 ? 'its many' : t.stops.length} stops`.replace(/keeps \d+ of its many/, 'keeps the rest of its many'));
      }
      add(`kept trip lost ${lost > 3 ? '4+' : lost} gained ${gained > 3 ? '4+' : gained}: ${where}${near ? ', a new stop within 2 min of it' : ''}`);
    }
    for (const t of ts.filter(t => !pairs.some(p => p[0] === t))) {
      const [from, to] = reached(t), kept = b.get(k)?.[0], there = elsewhere.flatMap(([d, x]) => x.trips.filter(o => id(o) === k).map(o => ({ d, o })));
      const loose = [...all].flatMap(([d, x]) => x.unmatched.filter(u => id(u) === k).map(u => `${d} ${clock(u.firstT)}-${clock(u.lastT)}`));
      const same = there.filter(({ o }) => o.vehicleId === t.vehicleId && reached(o)[0] <= to + 1800 && reached(o)[1] >= from - 1800);
      const next = now.trips.filter(o => o.vehicleId === t.vehicleId && reached(o)[0] <= to + 600 && reached(o)[1] >= from - 600);
      out.push(`gone trip: ${t.stops.length} stops ${clock(from)} to ${clock(to)}, ${Math.round(t.stops[0]?.[2] ?? 0)} s late; kept run ${kept ? `${kept.stops.length} stops ${clock(reached(kept)[0])} to ${clock(reached(kept)[1])}, same bus ${kept.vehicleId === t.vehicleId}` : 'none'}; the lost run's stop is ${t.stops.length === 1 ? ([...now.trips, ...elsewhere.flatMap(([, x]) => x.trips)].some(o => o.route === t.route && o.stops.length > 5 && o.stops[0][0] === t.stops[0][0]) ? 'the first of other trips on its route' : 'not the first of any trip on its route') : 'one of several'}; same bus and time on ${same.map(({ d, o }) => `${d} (${o.stops.length} stops ${clock(reached(o)[0])} to ${clock(reached(o)[1])}, ${Math.round(o.stops[0][2])} s late)`).join(', ') || 'no other day'}; as a run without a timetable trip: ${loose.join(', ') || 'no'}; its bus then on ${next.map(o => `a trip of ${o.stops.length} stops ${clock(reached(o)[0])} to ${clock(reached(o)[1])}, ${Math.round(o.stops[0]?.[2] ?? 0)} s late at its first${o.stops.length === t.stops.length && o.stops.every((x, i) => x[0] === t.stops[i][0] && Math.abs(x[1] - t.stops[i][1]) < 2) ? ' (THE SAME STOPS AND TIMES, another trip number)' : ''}`).join(', ') || 'nothing'}`);
    }
  }
  // Runs without a timetable trip that this day no longer has.
  const here = new Map<string, number>(); for (const r of [...now.trips, ...now.unmatched]) here.set(id(r), (here.get(id(r)) ?? 0) + 1);
  for (const u of was.unmatched) {
    const left = here.get(id(u)) ?? 0; if (left > 0) { here.set(id(u), left - 1); continue; }
    const over = (from: number, to: number) => from <= u.lastT + 60 && to >= u.firstT - 60;
    const trip = elsewhere.find(([, x]) => x.trips.some(o => o.tripId === u.tripId && o.vehicleId === u.vehicleId && over(...(reached(o) as [number, number]))));
    const run = elsewhere.find(([, x]) => x.unmatched.some(o => o.tripId === u.tripId && o.vehicleId === u.vehicleId && over(o.firstT, o.lastT)));
    const bus = [...all].some(([, x]) => x.trips.some(o => o.vehicleId === u.vehicleId && over(...(reached(o) as [number, number]))));
    const h = new Date(u.firstT * 1000).getHours();
    add(`run without a timetable trip gone, seen from ${h < 6 ? 'midnight to 6 AM' : h >= 22 ? '10 PM to midnight' : '6 AM to 10 PM'}, ${u.lastT - u.firstT < 180 ? 'under' : 'over'} 3 min: ${trip ? `now a trip on ${trip[0]}` : run ? `now such a run on ${run[0]}` : bus ? 'its bus was on another trip then' : `nowhere (${elsewhere.some(([, x]) => x.trips.some(o => o.tripId === u.tripId)) ? 'its trip number ran on another day here, so the timetable has it' : 'no trip here has its number'}; seen ${Math.round((u.lastT - u.firstT) / 60)} min)`}`);
  }
  // Trips the day didn't have before, up to 60 of them: when, how long, and whether the bus was saved as a run without a timetable trip.
  const extra = [...b].flatMap(([k, ns]) => ns.slice(a.get(k)?.length ?? 0));
  if (extra.length <= 60) for (const n of extra) {
    const [from, to] = reached(n), loose = was.unmatched.some(u => u.vehicleId === n.vehicleId && u.firstT <= to && u.lastT >= from), other = was.trips.some(t => t.vehicleId === n.vehicleId && reached(t)[0] <= to && reached(t)[1] >= from);
    out.push(`new trip: ${n.stops.length} stops ${clock(from)} to ${clock(to)}, ${Math.round(n.stops[0]?.[2] ?? 0)} s late at its first; the saved day had its bus ${loose ? 'on a run without a timetable trip' : other ? 'on another trip' : 'nowhere'} then`);
  }
  if (process.env.LIVE_STUDY_TARGETS) for (const [k, ts] of a) {
    const pairs = ownRuns(ts, b.get(k) ?? []), put = (t: TripRecordTrip, s: readonly [string, number, number], kind: string) => TARGETS.push({ date: was.date, tripId: t.tripId, vehicleId: t.vehicleId, at: s[1], stop: s[0], kind });
    for (const t of ts.filter(t => !pairs.some(p => p[0] === t))) if (t.stops.length < 3) put(t, t.stops[0], 'trip gone');
    for (const [t, n] of pairs) { const has = new Set(n.stops.map(s => s[0])); for (const s of t.stops) if (!has.has(s[0])) put(t, s, 'stop gone'); }
  }
  if (lostStops.size) out.unshift(`lost with nothing gained: ${lostStops.size} different stops on ${new Set([...lostStops.keys()].map(x => x.split('|')[0])).size} routes; the most at one stop ${Math.max(...lostStops.values())}`);
  return [...[...kinds].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${n} x ${k}`), ...out.slice(0, 40)];
}

export async function compare(store: Store, slug: string, dir: string, say: Say) {
  const old = await oldDays(store, slug), now = newDays(dir, slug);
  let smaller = 0;
  for (const o of old) {
    const next = now.get(o.date);
    if (!next) { say(`${o.date}: NO NEW FILE`); continue; }
    const c = compareDay(parse(await store.get(o.key)), next, now);
    if (c.smaller) smaller++;
    say(`${o.date}: ${line(c)}`);
    if (c.smaller) for (const l of traceLosses(parse(await store.get(o.key)), next, now)) say(`${o.date} why: ${l}`);
  }
  if (process.env.LIVE_STUDY_TARGETS) { writeFileSync(process.env.LIVE_STUDY_TARGETS, JSON.stringify(TARGETS.slice(0, 60))); say(`${TARGETS.length} lost stops and one-stop trips to follow`); }
  say(`${old.length} saved days compared, ${smaller} that lost something, ${old.filter(o => !now.has(o.date)).length} with no new file; code ${codeOf(now, old.map(o => o.date))}`);
}

export async function copy(store: Store, slug: string, say: Say) {
  const old = await oldDays(store, slug);
  let made = 0;
  for (const o of old) {
    const to = copyKey(o.key), there = await store.etag(to);
    if (there == null) { await store.copy(o.key, to); made++; }
    // The copy is read back and compared, not only its tag.
    if (!sameTag(await store.etag(to), o.etag) || text(await store.get(to)) !== text(await store.get(o.key))) throw new Error(`the copy of ${o.date} is not the saved file; nothing was replaced`);
  }
  say(`${old.length} saved days have a checked copy, ${made} made now`);
}

export async function replace(store: Store, slug: string, dir: string, code: string, allowed: ReadonlySet<string>, say: Say) {
  const old = await oldDays(store, slug), now = newDays(dir, slug), dates = old.map(o => o.date);
  if (codeOf(now, dates) !== code) throw new Error('the new days are not the ones that were compared; nothing was replaced');
  // Everything that could stop the agency is checked before its first file changes.
  for (const o of old) {
    const next = now.get(o.date);
    if (!next) throw new Error(`${o.date} has no new file; nothing was replaced`);
    if (!sameTag(await store.etag(copyKey(o.key)), o.etag)) throw new Error(`${o.date} has no checked copy; nothing was replaced`);
    if (compareDay(parse(await store.get(o.key)), next).smaller && !allowed.has(o.date)) throw new Error(`${o.date} gets smaller and isn't allowed to; nothing was replaced`);
  }
  let done = 0;
  for (const o of old) {
    const body = gzipSync(JSON.stringify(now.get(o.date)));
    await store.put(o.key, body, o.etag);
    if (!sameTag(await store.etag(o.key), md5(body)) || text(await store.get(o.key)) !== text(body)) {
      await store.copy(copyKey(o.key), o.key);
      throw new Error(`${o.date} was not saved whole, so its old file is back; ${done} days were replaced before it`);
    }
    done++;
  }
  say(`${done} days replaced and read back`);
}

export async function restore(store: Store, slug: string, say: Say) {
  const copies = await store.list(`${COPIES_PREFIX}${slug}/`);
  if (!copies.length) throw new Error('there are no copies to put back');
  for (const c of copies) {
    const key = tripRecordKey(slug, dayOf(c.key));
    await store.copy(c.key, key);
    if (!sameTag(await store.etag(key), c.etag) || text(await store.get(key)) !== text(await store.get(c.key))) throw new Error(`${dayOf(c.key)} was not put back`);
  }
  say(`${copies.length} old files put back`);
}

/** Study only: reads each copy back beside its original, byte for byte. Writes nothing. */
export async function check(store: Store, slug: string, say: Say) {
  const old = await oldDays(store, slug), copies = await store.list(`${COPIES_PREFIX}${slug}/`);
  let same = 0;
  for (const o of old) {
    const [a, b] = [await store.get(o.key), await store.get(copyKey(o.key))], day = parse(b);
    const ok = Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
    if (ok) same++;
    say(`${o.date}: ${ok ? 'the same bytes' : 'DIFFERENT'} (${a.length} and ${b.length}); the copy opens and holds ${day.trips.length} trips, ${stopTimes(day)} stop times, day ${day.date === o.date ? 'right' : 'WRONG'}; original last written ${new Date(o.at).toISOString()}`);
  }
  say(`${old.length} saved days, ${copies.length} copies, ${same} the same byte for byte`);
}

async function main() {
  const [mode, n, ...rest] = process.argv.slice(2);
  const args: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) args[rest[i].slice(2)] = rest[i + 1] ?? '';
  const slug = agencies()[Number(n) - 1];
  if (!slug) { if (mode === 'days') return; throw new Error(`no agency ${n}`); }
  const client = liveArchiveClient();
  if (!client) throw new Error('no R2 keys');
  const store = s3Store(client), say: Say = l => console.log(`agency ${n}${/^\d{4}-/.test(l) ? ' ' : ': '}${l}`);
  if (mode === 'days') { const old = await oldDays(store, slug); console.log(slug, old[0]?.date ?? '-', old.at(-1)?.date ?? '-', old.length); }
  else if (mode === 'compare') await compare(store, slug, args.new, say);
  else if (mode === 'check') await check(store, slug, say);
  else if (mode === 'copy') await copy(store, slug, say);
  else if (mode === 'replace') await replace(store, slug, args.new, args.code, new Set((args.smaller ?? '').split(',').filter(x => x.startsWith(`${n}:`)).map(x => x.slice(n.length + 1))), say);
  else if (mode === 'restore') await restore(store, slug, say);
  else throw new Error('first argument is days, compare, copy, replace or restore');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // The log is public, and a file or storage error can hold an agency's name in its path: only this script's own words are printed.
  main().catch(e => { console.error(e instanceof Error && e.constructor === Error && !('code' in e) ? `stopped: ${e.message}` : `stopped: ${e instanceof Error ? e.name : 'error'}`); process.exit(1); });
}
