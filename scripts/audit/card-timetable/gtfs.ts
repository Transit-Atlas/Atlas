/**
 * CIV-7187, EXPECTED SIDE: what the timetable says. The check's own GTFS reading. It shares no code with the pipeline or the route card, on purpose: a
 * check that read the timetable their way would repeat their mistakes. The one app import splits a quoted CSV line. cardTimetableImports-7187.test.ts holds it to that.
 */
import JSZip from 'jszip';
import { csvTextRows } from '../../../shared/csvText';

export interface Departure {
  /** Minutes after the service day's midnight. */
  min: number;
  routeId: string;
  dir: string;
  serviceId: string;
  headsign: string;
  lastStopName: string;
  /** The time was interpolated here, not written in the feed. */
  estimated: boolean;
}
export interface Feed {
  routes: { id: string; shortName: string; longName: string }[];
  stopIds: Set<string>;
  stopNames: Map<string, string>;
  /** Departures at each asked stop (a bus that can be boarded: not the trip's last stop, pickup allowed). */
  departures: Map<string, Departure[]>;
  /** Trips that only arrive or set down at an asked stop. */
  arrivals: Map<string, Departure[]>;
  /** A trip's second or later boarding call at an asked stop, left out of `departures`. */
  again: Map<string, Departure[]>;
  /** "<route id>|<direction id>" where the feed files both ways under one direction: a trip runs another's ends reversed. */
  twoWay: Set<string>;
  /** Each route's trips, first stop to last, for the lines of a card with no rows. */
  starts: Map<string, { min: number; end: number; serviceId: string; dir: string }[]>;
  /** The service ids running on a date (YYYYMMDD). */
  servicesOn: (ymd: string) => Set<string>;
  firstDate: string;
  lastDate: string;
}

/** One line's fields: the shared CSV reader where a field is quoted, a plain split otherwise (millions of stop times). */
const fieldsOf = (line: string): string[] => (line.includes('"') ? csvTextRows(line)[0] ?? [] : line.split(','));

/** Streams one file of the zip, row by row, as a lookup by column name. A missing file yields no rows. */
async function eachRow(zip: JSZip, name: string, onRow: (get: (column: string) => string) => void): Promise<void> {
  const file = zip.file(name) ?? zip.file(new RegExp(`(^|/)${name.replace('.', '\\.')}$`))[0];
  if (!file) return;
  let columns: Map<string, number> | null = null;
  let fields: string[] = [];
  const get = (column: string) => { const i = columns!.get(column); return i == null ? '' : (fields[i] ?? '').trim(); };
  let rest = '';
  const line = (raw: string) => {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!text) return;
    if (!columns) columns = new Map(fieldsOf(text.replace(/^\uFEFF/, '')).map((c, i) => [c.trim(), i]));
    else { fields = fieldsOf(text); onRow(get); }
  };
  await new Promise<void>((done, fail) => {
    const stream = file.nodeStream('nodebuffer');
    const decoder = new TextDecoder();
    stream.on('data', (chunk: Buffer) => {
      const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n');
      rest = parts.pop()!;
      for (const p of parts) line(p);
    });
    stream.on('error', fail);
    stream.on('end', () => { line(rest + decoder.decode()); done(); });
  });
}

export function minutesOf(time: string): number | null {
  const m = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(time.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60 : null;
}

const WEEKDAY_COLUMNS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const dayOfWeek = (ymd: string) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();

interface Trip { routeId: string; dir: string; serviceId: string; headsign: string }
interface Call { seq: number; stop: string; min: number | null; noPickup: boolean; headsign: string }

export async function readCheckFeed(buffer: Buffer | Uint8Array, askedStops: ReadonlySet<string>): Promise<Feed> {
  const zip = await JSZip.loadAsync(buffer);
  const routes: Feed['routes'] = [];
  await eachRow(zip, 'routes.txt', g => routes.push({ id: g('route_id'), shortName: g('route_short_name'), longName: g('route_long_name') }));
  const stopNames = new Map<string, string>();
  await eachRow(zip, 'stops.txt', g => stopNames.set(g('stop_id'), g('stop_name')));
  const trips = new Map<string, Trip>();
  await eachRow(zip, 'trips.txt', g => trips.set(g('trip_id'), { routeId: g('route_id'), dir: g('direction_id'), serviceId: g('service_id'), headsign: g('trip_headsign') }));

  // First pass: each trip's first and last stop, and which trips call at an asked stop.
  const ends = new Map<string, { firstSeq: number; lastSeq: number; firstStop: string; lastStop: string; start: number | null; end: number | null }>();
  const wanted = new Set<string>();
  await eachRow(zip, 'stop_times.txt', g => {
    const id = g('trip_id'), seq = Number(g('stop_sequence')), stop = g('stop_id');
    const start = minutesOf(g('departure_time') || g('arrival_time'));
    const e = ends.get(id);
    if (!e) ends.set(id, { firstSeq: seq, lastSeq: seq, firstStop: stop, lastStop: stop, start, end: start });
    else {
      if (seq < e.firstSeq) { e.firstSeq = seq; e.firstStop = stop; e.start = start; }
      if (seq > e.lastSeq) { e.lastSeq = seq; e.lastStop = stop; e.end = start; }
    }
    if (askedStops.has(stop)) wanted.add(id);
  });
  // Second pass: the whole trip for those, so a blank time can be placed between its timed neighbours.
  const calls = new Map<string, Call[]>();
  await eachRow(zip, 'stop_times.txt', g => {
    const id = g('trip_id');
    if (!wanted.has(id)) return;
    let list = calls.get(id);
    if (!list) calls.set(id, list = []);
    list.push({ seq: Number(g('stop_sequence')), stop: g('stop_id'), min: minutesOf(g('departure_time') || g('arrival_time')), noPickup: g('pickup_type') === '1', headsign: g('stop_headsign') });
  });
  const frequencies = new Map<string, { start: number; end: number; every: number }[]>();
  await eachRow(zip, 'frequencies.txt', g => {
    const start = minutesOf(g('start_time')), end = minutesOf(g('end_time')), every = Number(g('headway_secs')) / 60;
    if (start == null || end == null || !(every > 0)) return;
    const id = g('trip_id');
    (frequencies.get(id) ?? frequencies.set(id, []).get(id)!).push({ start, end, every });
  });
  /** The minutes each run of a trip starts at, as offsets from its written times. */
  const offsets = (id: string): number[] => {
    const rows = frequencies.get(id), first = ends.get(id)?.start;
    if (!rows || first == null) return [0];
    return rows.flatMap(r => Array.from({ length: Math.max(0, Math.ceil((r.end - r.start) / r.every)) }, (_, i) => r.start + i * r.every - first));
  };

  const departures = new Map<string, Departure[]>(), arrivals = new Map<string, Departure[]>(), again = new Map<string, Departure[]>();
  for (const [id, list] of calls) {
    const trip = trips.get(id), end = ends.get(id)!;
    if (!trip) continue;
    list.sort((a, b) => a.seq - b.seq);
    const runs = offsets(id);
    const seen = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      const call = list[i];
      if (!askedStops.has(call.stop)) continue;
      let min = call.min;
      if (min == null) {
        let a = i - 1, b = i + 1;
        while (a >= 0 && list[a].min == null) a--;
        while (b < list.length && list[b].min == null) b++;
        if (a < 0 || b >= list.length) continue;
        min = list[a].min! + (list[b].min! - list[a].min!) * (i - a) / (b - a);
      }
      const boards = !call.noPickup && call.seq !== end.lastSeq;
      // The same stop listed twice running is one call, a layover.
      if (seen.has(call.stop) && (!boards || list[i - 1]?.stop === call.stop)) continue;
      const into = !boards ? arrivals : seen.has(call.stop) ? again : departures;
      let at = into.get(call.stop);
      if (!at) into.set(call.stop, at = []);
      if (boards) seen.add(call.stop);
      for (const offset of runs) {
        at.push({ min: min + offset, routeId: trip.routeId, dir: trip.dir, serviceId: trip.serviceId, headsign: call.headsign || trip.headsign, lastStopName: stopNames.get(end.lastStop) ?? '', estimated: call.min == null });
      }
    }
  }
  const starts = new Map<string, { min: number; end: number; serviceId: string; dir: string }[]>();
  for (const [id, trip] of trips) {
    const first = ends.get(id)?.start;
    if (first == null) continue;
    let list = starts.get(trip.routeId);
    if (!list) starts.set(trip.routeId, list = []);
    const last = ends.get(id)!.end ?? first;
    for (const offset of offsets(id)) list.push({ min: first + offset, end: last + offset, serviceId: trip.serviceId, dir: trip.dir });
  }

  // Both ways under one direction: some trip starts where another of the route and direction ends, and ends where it starts.
  const pairs = new Set<string>(), twoWay = new Set<string>();
  for (const [id, trip] of trips) {
    const e = ends.get(id);
    if (!e) continue;
    const from = stopNames.get(e.firstStop) || e.firstStop, to = stopNames.get(e.lastStop) || e.lastStop;
    if (from === to) continue;
    const way = `${trip.routeId}|${trip.dir}`;
    if (pairs.has(`${way}|${to}|${from}`)) twoWay.add(way);
    pairs.add(`${way}|${from}|${to}`);
  }

  const calendar: { serviceId: string; days: boolean[]; from: string; to: string }[] = [];
  await eachRow(zip, 'calendar.txt', g => calendar.push({ serviceId: g('service_id'), days: WEEKDAY_COLUMNS.map(c => g(c) === '1'), from: g('start_date'), to: g('end_date') }));
  const exceptions = new Map<string, { serviceId: string; added: boolean }[]>();
  await eachRow(zip, 'calendar_dates.txt', g => {
    const date = g('date');
    (exceptions.get(date) ?? exceptions.set(date, []).get(date)!).push({ serviceId: g('service_id'), added: g('exception_type') === '1' });
  });
  const allDates = [...calendar.flatMap(c => [c.from, c.to]), ...exceptions.keys()].filter(d => /^\d{8}$/.test(d)).sort();
  const cache = new Map<string, Set<string>>();
  const servicesOn = (ymd: string) => {
    let on = cache.get(ymd);
    if (on) return on;
    const weekday = dayOfWeek(ymd);
    on = new Set(calendar.filter(c => c.from <= ymd && ymd <= c.to && c.days[weekday]).map(c => c.serviceId));
    for (const e of exceptions.get(ymd) ?? []) if (e.added) on.add(e.serviceId); else on.delete(e.serviceId);
    cache.set(ymd, on);
    return on;
  };
  return { routes, stopIds: new Set(stopNames.keys()), stopNames, departures, arrivals, again, twoWay, starts, servicesOn, firstDate: allDates[0] ?? '', lastDate: allDates[allDates.length - 1] ?? '' };
}
