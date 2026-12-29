#!/usr/bin/env npx tsx
/**
 * CIV-3224: compare an agency's GTFS-realtime trip direction_id with the static GTFS's direction_id for the same trip_id,
 * per route. Read-only: it fetches the agency's public realtime feeds and its static feed, changes nothing and contacts
 * no one.
 *
 *   npx tsx scripts/live/rt-direction-check.ts --slug burlington [--zip path/to/gtfs.zip] [--out report.md]
 *
 * The realtime URLs are the recorder's own (shared/liveArchiveFeeds.ts); feeds that need an API key are skipped. The
 * static feed is --zip, else the agency config's feedUrl. Joined on trip_id; a realtime trip with no direction_id, or one
 * the static feed doesn't list, is counted but never compared.
 *
 * Whether a mismatch reaches Atlas: Live's vehicle direction comes from the static trip when the schedule is loaded
 * (local-api/scheduleTrips.ts resolveTripDisplay), and from the realtime direction_id only without one, so a mismatch is
 * informational where the schedule join works.
 */
import '../../shared/count-reads.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { parseCsv } from '../../pipeline/parseGtfs.js';
import { isEntryPoint, parseFlags } from '../../pipeline/historyPublishLib.js';
import { LIVE_ARCHIVE_POSITION_FEEDS, LIVE_ARCHIVE_TRIP_FEEDS } from '../../shared/liveArchiveFeeds.js';

export interface StaticTrip { routeId: string; directionId: number | null }
export interface RtTrip { tripId: string; routeId: string | null; directionId: number | null }

export interface RouteDirectionReport {
  routeId: string;
  seen: number;
  /** Trips whose realtime and static direction_id are both known. */
  compared: number;
  mismatched: number;
  /** The realtime direction_id values seen on compared trips, with counts ("0": 7 means every trip says 0). */
  rtValues: Record<string, number>;
  examples: Array<{ tripId: string; rt: number; static: number }>;
  /** Seen trips the static feed doesn't list, or with no direction_id on either side. */
  notCompared: number;
}

/** Per-route comparison of one realtime feed's trips with the static trips (each trip_id counted once). */
export function compareDirections(staticTrips: ReadonlyMap<string, StaticTrip>, rt: readonly RtTrip[], maxExamples = 3): RouteDirectionReport[] {
  const byRoute = new Map<string, RouteDirectionReport>();
  const seenTrip = new Set<string>();
  for (const t of rt) {
    if (!t.tripId || seenTrip.has(t.tripId)) continue;
    seenTrip.add(t.tripId);
    const st = staticTrips.get(t.tripId);
    const routeId = t.routeId || st?.routeId || '(no route)';
    const r = byRoute.get(routeId) ?? { routeId, seen: 0, compared: 0, mismatched: 0, rtValues: {}, examples: [], notCompared: 0 };
    byRoute.set(routeId, r);
    r.seen++;
    if (!st || st.directionId == null || t.directionId == null) { r.notCompared++; continue; }
    r.compared++;
    r.rtValues[String(t.directionId)] = (r.rtValues[String(t.directionId)] ?? 0) + 1;
    if (t.directionId !== st.directionId) {
      r.mismatched++;
      if (r.examples.length < maxExamples) r.examples.push({ tripId: t.tripId, rt: t.directionId, static: st.directionId });
    }
  }
  return [...byRoute.values()].sort((a, b) => b.mismatched - a.mismatched || a.routeId.localeCompare(b.routeId, undefined, { numeric: true }));
}

/** The report as markdown: the routes with a mismatch, then a one-line total. */
export function reportMarkdown(slug: string, source: string, rows: readonly RouteDirectionReport[]): string {
  const bad = rows.filter(r => r.mismatched > 0);
  const total = rows.reduce((n, r) => n + r.compared, 0);
  const lines = [`**${slug}, ${source}:** ${bad.length} of ${rows.length} routes have trips whose realtime direction_id differs from the static feed (${bad.reduce((n, r) => n + r.mismatched, 0)} of ${total} compared trips).`];
  for (const r of bad) {
    const values = Object.entries(r.rtValues).map(([v, n]) => `${v}: ${n}`).join(', ');
    const one = Object.keys(r.rtValues).length === 1 ? ' (the same value on every trip)' : '';
    lines.push(`- route ${r.routeId}: ${r.mismatched} of ${r.compared} trips differ; realtime values ${values}${one}. Examples: ${r.examples.map(e => `${e.tripId} (realtime ${e.rt}, static ${e.static})`).join(', ')}.`);
  }
  return lines.join('\n');
}

export async function staticTripsFromZip(buf: Buffer): Promise<Map<string, StaticTrip>> {
  const zip = await JSZip.loadAsync(buf);
  const entry = zip.file('trips.txt') ?? zip.file(Object.keys(zip.files).find(f => f.endsWith('/trips.txt')) ?? '');
  if (!entry) throw new Error('static feed has no trips.txt');
  const out = new Map<string, StaticTrip>();
  for (const t of parseCsv<{ trip_id: string; route_id: string; direction_id?: string }>(await entry.async('text'))) {
    const d = t.direction_id === '' || t.direction_id == null ? null : Number(t.direction_id);
    out.set(t.trip_id, { routeId: t.route_id, directionId: Number.isFinite(d) ? d : null });
  }
  return out;
}

export async function rtTrips(url: string, kind: 'positions' | 'trips'): Promise<RtTrip[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(Buffer.from(await res.arrayBuffer()));
  const out: RtTrip[] = [];
  for (const e of feed.entity) {
    const trip = kind === 'positions' ? e.vehicle?.trip : e.tripUpdate?.trip;
    if (!trip?.tripId) continue;
    const d = trip.directionId;
    out.push({ tripId: trip.tripId, routeId: trip.routeId || null, directionId: d == null ? null : Number(d) });
  }
  return out;
}

async function main(): Promise<void> {
  const { values } = parseFlags(process.argv.slice(2), ['--slug', '--zip', '--out'], []);
  const slug = values['--slug'];
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error('Usage: rt-direction-check.ts --slug <slug> [--zip gtfs.zip] [--out report.md]');
  let buf: Buffer;
  if (values['--zip']) buf = readFileSync(values['--zip']);
  else {
    const feedUrl = (JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { feedUrl?: string }).feedUrl;
    if (!feedUrl) throw new Error(`${slug} has no feedUrl; pass --zip`);
    const res = await fetch(feedUrl);
    if (!res.ok) throw new Error(`${feedUrl}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
  }
  const staticTrips = await staticTripsFromZip(buf);
  const parts: string[] = [];
  const feeds: Array<{ url: string; kind: 'positions' | 'trips'; key?: string }> = [
    ...LIVE_ARCHIVE_POSITION_FEEDS.filter(f => f.slug === slug).map(f => ({ url: f.url, kind: 'positions' as const, key: f.apiKeyHeader })),
    ...LIVE_ARCHIVE_TRIP_FEEDS.filter(f => f.slug === slug).map(f => ({ url: f.url, kind: 'trips' as const, key: f.apiKeyHeader })),
  ];
  if (feeds.length === 0) throw new Error(`${slug} has no realtime feed in shared/liveArchiveFeeds.ts`);
  for (const f of feeds) {
    if (f.key) { parts.push(`**${slug}, ${f.kind}:** skipped (needs ${f.key}).`); continue; }
    parts.push(reportMarkdown(slug, f.kind === 'positions' ? 'vehicle positions' : 'trip updates', compareDirections(staticTrips, await rtTrips(f.url, f.kind))));
  }
  const md = `${parts.join('\n\n')}\n\nRead ${new Date().toISOString()}; static trips: ${staticTrips.size}.`;
  if (values['--out']) writeFileSync(values['--out'], md);
  console.log(md);
}

if (isEntryPoint(import.meta.url)) main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
