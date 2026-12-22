/**
 * stopsMeta.ts — derive per-stop facts (routes served, direction of travel)
 * from a parsed GTFS feed, for export as atlas/{slug}-stops-meta.json.
 *
 * Consumers (e.g. Transit Stats) use this as a read-only facts layer: official
 * stop names are exported verbatim, direction is only asserted when the
 * schedule overwhelmingly agrees, and nothing here modifies the feed.
 *
 * Direction rules (mirrors Transit Stats Tools/backfill-stop-metadata.js):
 *  - tally direction words from trip_headsign prefixes across every scheduled
 *    visit to the stop ("East - 10 Van Horne...", "Northbound to ...", "NB ...")
 *  - assert a direction only when >= 90% of recognized visits agree
 *  - a side-of-street suffix in the official stop name ("... South Side")
 *    vetoes a contradicting headsign majority; it is also used as a fallback
 *    when headsigns carry no direction words at all
 *  - CIV-4357 (#2226): a tag stays only where at least STOP_DIRECTION_BEARING_SHARE
 *    of the stop's departures head that way, by the bearing to each trip's next
 *    stop ("North Berkeley BART" tagged stops Northbound where buses head west)
 */
import type { GtfsData } from '../types/gtfs.js';
import { STOP_DIRECTION_BEARING_SHARE } from '../shared/rules/limits.js';
import { totalDepartures } from '../shared/combinedService.js';
import { readStopTimes } from './stopTimesView.js';

export interface StopMetaEntry {
  code: string | null;
  id: string;
  name: string; // verbatim GTFS stop_name — never normalized
  lat: number | null;
  lon: number | null;
  routes: string[]; // route_short_names, most-served first
  direction?: 'Northbound' | 'Southbound' | 'Eastbound' | 'Westbound';
}

export interface StopsMetaFile {
  generatedAt: string;
  stopCount: number;
  stops: StopMetaEntry[];
}

const DIR_WORD: Record<string, StopMetaEntry['direction']> = {
  north: 'Northbound', south: 'Southbound', east: 'Eastbound', west: 'Westbound',
  nb: 'Northbound', sb: 'Southbound', eb: 'Eastbound', wb: 'Westbound',
};

const DIRECTION_AGREEMENT = 0.9;

/** Direction word at the start of a headsign: "East - 10 ...", "Northbound to ...", "NB via ..." */
export function headsignDirection(headsign: string | undefined): StopMetaEntry['direction'] | null {
  const m = /^(north|south|east|west|nb|sb|eb|wb)(?:bound)?\b/i.exec((headsign ?? '').trim());
  return m ? DIR_WORD[m[1].toLowerCase()] : null;
}

/**
 * CIV-4357 (#2226): the compass way a bus heads from one stop to the next, by the straight-line bearing between them
 * (north 315°-45°, east 45°-135°, south 135°-225°, west 225°-315°); null where the two stops share a point.
 */
export function departureDirection(from: { lat: number; lon: number }, to: { lat: number; lon: number }): StopMetaEntry['direction'] | null {
  const rad = Math.PI / 180;
  const dLon = (to.lon - from.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(to.lat * rad);
  const x = Math.cos(from.lat * rad) * Math.sin(to.lat * rad) - Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(dLon);
  if (x === 0 && y === 0) return null;
  const bearing = (Math.atan2(y, x) / rad + 360) % 360;
  return bearing >= 315 || bearing < 45 ? 'Northbound' : bearing < 135 ? 'Eastbound' : bearing < 225 ? 'Southbound' : 'Westbound';
}

/** Side-of-street suffix in an official stop name: "... at X St South Side" */
export function nameSuffixDirection(name: string | undefined): StopMetaEntry['direction'] | null {
  const m = /\b(north|south|east|west)\s*side\b/i.exec(name ?? '');
  return m ? DIR_WORD[m[1].toLowerCase()] : null;
}

export function buildStopsMeta(gtfs: GtfsData): StopsMetaFile {
  const routeShortName = new Map<string, string>();
  for (const r of gtfs.routes ?? []) {
    if (r.route_short_name) routeShortName.set(r.route_id, r.route_short_name);
  }

  const tripInfo = new Map<string, { route: string | undefined; dir: StopMetaEntry['direction'] | null }>();
  for (const t of gtfs.trips ?? []) {
    tripInfo.set(t.trip_id, {
      route: routeShortName.get(t.route_id),
      // CIV-4020: the feed's own headsign where headsignFromLastStop renamed the trip (its direction word is gone).
      dir: headsignDirection(t.feed_headsign ?? t.trip_headsign),
    });
  }

  // One pass over stop_times: per stop, tally routes and headsign directions
  const tallies = new Map<string, { routes: Map<string, number>; dirs: Map<string, number> }>();
  const tripStops = new Map<string, { seq: number; stop: string }[]>();
  for (const st of readStopTimes(gtfs)) {
    const info = tripInfo.get(st.trip_id);
    if (!info) continue;
    let tally = tallies.get(st.stop_id);
    if (!tally) {
      tally = { routes: new Map(), dirs: new Map() };
      tallies.set(st.stop_id, tally);
    }
    if (info.route) tally.routes.set(info.route, (tally.routes.get(info.route) ?? 0) + 1);
    if (info.dir) tally.dirs.set(info.dir, (tally.dirs.get(info.dir) ?? 0) + 1);
    let seq = tripStops.get(st.trip_id);
    if (!seq) { seq = []; tripStops.set(st.trip_id, seq); }
    seq.push({ seq: Number(st.stop_sequence), stop: st.stop_id });
  }

  // CIV-4357: where each departure heads, by the bearing to its trip's next stop.
  const coords = new Map<string, { lat: number; lon: number }>();
  for (const s of gtfs.stops ?? []) {
    const lat = Number.parseFloat(s.stop_lat);
    const lon = Number.parseFloat(s.stop_lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) coords.set(s.stop_id, { lat, lon });
  }
  const headings = new Map<string, Map<string, number>>();
  for (const seq of tripStops.values()) {
    seq.sort((a, b) => a.seq - b.seq);
    for (let i = 0; i + 1 < seq.length; i++) {
      const from = coords.get(seq[i].stop);
      const to = coords.get(seq[i + 1].stop);
      const way = from && to ? departureDirection(from, to) : null;
      if (!way) continue;
      let h = headings.get(seq[i].stop);
      if (!h) { h = new Map(); headings.set(seq[i].stop, h); }
      h.set(way, (h.get(way) ?? 0) + 1);
    }
  }
  tripStops.clear();

  const stops: StopMetaEntry[] = [];
  for (const stop of gtfs.stops ?? []) {
    const tally = tallies.get(stop.stop_id);
    if (!tally) continue; // unserved stop (entrances, unused records)

    const routes = [...tally.routes.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r);
    const dirs = [...tally.dirs.entries()].sort((a, b) => b[1] - a[1]);
    const total = dirs.reduce((n, [, c]) => n + c, 0);
    const majority = total > 0 && dirs[0][1] / total >= DIRECTION_AGREEMENT
      ? (dirs[0][0] as StopMetaEntry['direction'])
      : null;
    const suffix = nameSuffixDirection(stop.stop_name);

    let direction: StopMetaEntry['direction'] | null = majority;
    if (majority && suffix && majority !== suffix) direction = null; // signals disagree — assert nothing
    if (!direction && total === 0 && suffix) direction = suffix; // no headsign signal at all — trust the name
    // CIV-4357: keep the tag only where at least STOP_DIRECTION_BEARING_SHARE of the stop's departures head that way.
    if (direction) {
      const h = headings.get(stop.stop_id);
      const departures = h ? totalDepartures([...h.values()]) : 0;
      if (departures === 0 || (h!.get(direction) ?? 0) / departures < STOP_DIRECTION_BEARING_SHARE) direction = null;
    }

    const lat = Number.parseFloat(stop.stop_lat);
    const lon = Number.parseFloat(stop.stop_lon);
    stops.push({
      code: stop.stop_code?.trim() || null,
      id: stop.stop_id,
      name: stop.stop_name,
      lat: Number.isFinite(lat) ? lat : null,
      lon: Number.isFinite(lon) ? lon : null,
      routes,
      ...(direction ? { direction } : {}),
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    stopCount: stops.length,
    stops,
  };
}
