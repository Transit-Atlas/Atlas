/**
 * Suspicious-trip flags (CIV-3299): pure checks that point a person at a GTFS trip worth comparing with the agency's
 * published timetable. A flag is evidence for review, never an error and never "confirmed". Not wired into the
 * pipeline; validateGtfs reports them as warnings (CIV-3304). Thresholds: shared/rules/tripFlags.ts.
 *
 * Times of 24:00 and later are GTFS's valid way to write service past midnight. They are never flagged for their
 * format, only for a pattern (CIV-3303): a 25:10 trip on a daytime route can still be out of line.
 */
import { gtfsTimeToMinutes } from '../shared/connections';
import { metresBetween } from '../shared/geoDistance';
import { median } from '../shared/segmentStats';
import { ROUTE_TYPE } from '../shared/rules/modes';
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import { TRIP_FLAG_RULES, type TripFlagRules } from '../shared/rules/tripFlags';
import type { GtfsData } from '../types/gtfs';

export type TripFlagRule = 'time-of-day-isolated' | 'speed-too-fast' | 'speed-too-slow' | 'times-backwards' | 'stop-far-from-area';

/**
 * The validateGtfs warning code for each rule (CIV-3304). Warnings only: a flag never blocks a release and is never
 * "confirmed"; only the agency's published timetable or notice can confirm a problem.
 */
export const TRIP_FLAG_CODES: Record<TripFlagRule, string> = {
  'time-of-day-isolated': 'W090',
  'speed-too-fast': 'W091',
  'speed-too-slow': 'W092',
  'times-backwards': 'W093',
  'stop-far-from-area': 'W094',
};

/**
 * Every suspicious-trip flag for a feed, in rule order. Trips whose service never runs are left out of every check
 * (CIV-3532 follow-up): MBTA publishes "canonical" pattern trips and shuttle "-sample" trips, timed from 00:00, on a
 * service with no days and no added dates, and they are not service anyone can ride. Only read when the calendar is given.
 */
export function flagSuspiciousTrips(gtfs: SpeedFlagInput & Partial<Pick<GtfsData, 'calendar' | 'calendarDates'>>): TripFlag[] {
  const idle = servicesWithoutRunningDates(gtfs);
  const input = idle.size ? { ...gtfs, trips: gtfs.trips.filter(t => !idle.has(t.service_id)) } : gtfs;
  return [...flagTripTimeOfDay(input), ...flagTripSpeed(input), ...flagTripBackwardsTimes(input), ...flagFarStops(input)];
}

const DAY_FIELDS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

/**
 * The trips' service_ids that never run: no calendar.txt row with a day set and a start no later than its end, and no
 * date added in calendar_dates.txt. Empty when the feed gives neither file, so a caller without the calendar loses nothing.
 */
export function servicesWithoutRunningDates(gtfs: Pick<GtfsData, 'trips'> & Partial<Pick<GtfsData, 'calendar' | 'calendarDates'>>): Set<string> {
  if (!gtfs.calendar?.length && !gtfs.calendarDates?.length) return new Set();
  const runs = new Set<string>();
  for (const c of gtfs.calendar ?? []) if (c.start_date <= c.end_date && DAY_FIELDS.some(d => c[d] === '1')) runs.add(c.service_id);
  for (const d of gtfs.calendarDates ?? []) if (d.exception_type === '1') runs.add(d.service_id);
  return new Set(gtfs.trips.map(t => t.service_id).filter(id => !runs.has(id)));
}

export interface TripFlag {
  /** Which check fired. */
  rule: TripFlagRule;
  tripId: string;
  routeId: string;
  /** One line a person can check against the timetable: the trip's times and what they were compared with. */
  evidence: string;
  /** CIV-3557: a speed flag's leg, from the timing stop it leaves to the one it reaches (stop_ids), with its scheduled minutes and its km (straight lines stop to stop). */
  leg?: { fromStopId: string; toStopId: string; minutes: number; km: number };
}

/**
 * CIV-3557: the speed-too-fast flags on some routes (by route_id; every route when none are listed), the way the weekly
 * feed watch reads a reported problem: with maxKmh, a plain cap with no minute-rounding allowance. One reading for the
 * watch (feed-problem-watch.ts) and for the timetable's flagged legs (pipeline/timetable.ts), so the warning Atlas
 * Studio gives clears in the same rebuild the watch reads the feed fixed.
 */
export function flagSpeedOnRoutes(gtfs: SpeedFlagInput, routes?: readonly string[], maxKmh?: number): TripFlag[] {
  const want = routes?.length ? new Set(routes) : null;
  const trips = want ? gtfs.trips.filter(t => want.has(t.route_id)) : gtfs.trips;
  const tripIds = new Set(trips.map(t => t.trip_id));
  const input = want ? { ...gtfs, trips, stopTimes: gtfs.stopTimes.filter(st => tripIds.has(st.trip_id)) } : gtfs;
  return flagTripSpeed(input, maxKmh ? { ...TRIP_FLAG_RULES.speed, tooFastKmh: maxKmh, tooFastKmhRail: maxKmh, roundingMinutes: 0 } : undefined)
    .filter(f => f.rule === 'speed-too-fast');
}

export type TripFlagInput = Pick<GtfsData, 'trips' | 'stopTimes'> & Partial<Pick<GtfsData, 'frequencies' | 'calendar' | 'calendarDates'>>;

/**
 * Trips run by frequencies.txt. Their stop times are a template: only the times relative to the first stop mean
 * anything, and some feeds stretch the template over the whole service window (Clemson CAT's Gold Route template runs
 * 07:00 to 18:07, its frequency window). So the time-of-day check skips them, the speed check judges only "too fast",
 * and the backwards check, which reads relative order, runs as usual (CIV-3299 follow-up).
 */
export function frequencyTripIds(gtfs: Partial<Pick<GtfsData, 'frequencies'>>): Set<string> {
  return new Set((gtfs.frequencies ?? []).map(f => f.trip_id));
}

/** "HH:MM" on the 24-hour clock, from minutes after the service day's midnight (25:10 reads 01:10). */
export function clockText(minutes: number): string {
  const m = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

interface TripSpan { tripId: string; routeId: string; serviceId: string; first: number; last: number }

/** Each trip's first departure and last arrival, in minutes after the service day's midnight. */
export function tripSpans(gtfs: TripFlagInput): TripSpan[] {
  const byTrip = new Map<string, { seq: number; dep: number | null; arr: number | null }[]>();
  for (const st of gtfs.stopTimes) {
    let rows = byTrip.get(st.trip_id);
    if (!rows) byTrip.set(st.trip_id, (rows = []));
    rows.push({ seq: Number(st.stop_sequence), dep: gtfsTimeToMinutes(st.departure_time), arr: gtfsTimeToMinutes(st.arrival_time) });
  }
  const out: TripSpan[] = [];
  for (const trip of gtfs.trips) {
    const rows = byTrip.get(trip.trip_id);
    if (!rows?.length) continue;
    rows.sort((a, b) => a.seq - b.seq);
    const timed = rows.map(r => r.dep ?? r.arr).filter((t): t is number => t != null);
    if (!timed.length) continue;
    const lastRow = [...rows].reverse().find(r => (r.arr ?? r.dep) != null);
    out.push({ tripId: trip.trip_id, routeId: trip.route_id, serviceId: trip.service_id, first: timed[0], last: lastRow?.arr ?? lastRow?.dep ?? timed[0] });
  }
  return out;
}

/**
 * CIV-3300: a trip isolated from the rest of its own route's trips on the same day type (service_id). Ryan, 2026-11-29:
 * "Yes if there were hourly buses all night then it's a different story but this is clearly different." Siskiyou Route
 * 5 runs 8 weekday trips 10:55 AM to 6:17 PM; a trip at 2:42 AM sits 8 hours and more from them on both sides.
 *
 * Trips are placed around the 24-hour clock (25:10 is 01:10), so a run of night trips crossing midnight is one run.
 * A trip is flagged when the empty gap both before and after it is at least `isolationGapMinutes` and at least
 * `spacingMultiple` times the route's usual spacing (the median gap between its other trips), with `minOtherTrips`
 * others to compare with. Hourly service all night never flags: each night trip has a trip an hour either side.
 * Known limit: when several trips are mis-coded the same way they form their own run, and nothing flags.
 */
export function flagTripTimeOfDay(gtfs: TripFlagInput, rules: TripFlagRules['timeOfDay'] = TRIP_FLAG_RULES.timeOfDay): TripFlag[] {
  const groups = new Map<string, TripSpan[]>();
  const templated = frequencyTripIds(gtfs);
  const days = serviceWeekdays(gtfs);
  for (const s of tripSpans(gtfs)) {
    if (templated.has(s.tripId)) continue;
    const key = `${s.routeId}\u0000${days.get(s.serviceId) ?? s.serviceId}`;
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(s);
  }
  const flags: TripFlag[] = [];
  for (const trips of groups.values()) {
    if (trips.length < rules.minOtherTrips + 1) continue;
    const clock = (t: TripSpan) => ((t.first % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    const sorted = [...trips].sort((a, b) => clock(a) - clock(b));
    const n = sorted.length;
    // Gap from each trip to the next around the clock (the last trip's gap wraps to the first trip of the next day).
    const after = sorted.map((t, i) => (i + 1 < n ? clock(sorted[i + 1]) - clock(t) : clock(sorted[0]) + MINUTES_PER_DAY - clock(t)));
    for (let i = 0; i < n; i++) {
      const t = sorted[i];
      const gapBefore = after[(i - 1 + n) % n], gapAfter = after[i];
      // The route's usual spacing, from its other trips: the gaps either side of this one are left out and the gap
      // that spans it is put back.
      const spacing = median([...after.filter((_, j) => j !== i && j !== (i - 1 + n) % n), gapBefore + gapAfter]) ?? 0;
      const need = Math.max(rules.isolationGapMinutes, rules.spacingMultiple * spacing);
      if (gapBefore < need || gapAfter < need) continue;
      const prev = sorted[(i - 1 + n) % n], next = sorted[(i + 1) % n];
      flags.push({
        rule: 'time-of-day-isolated', tripId: t.tripId, routeId: t.routeId,
        evidence: `trip ${t.tripId} on route ${t.routeId} (service ${t.serviceId}) runs ${clockText(t.first)}-${clockText(t.last)}; the route's trip before it starts at ${clockText(prev.first)} (${Math.round(gapBefore)} min earlier) and the one after at ${clockText(next.first)} (${Math.round(gapAfter)} min later), against a usual spacing of ${Math.round(spacing)} min over ${n - 1} other trips`,
      });
    }
  }
  return flags;
}

/**
 * CIV-4606: the weekdays each service_id runs on (calendar.txt's day flags plus the weekdays of dates calendar_dates.txt
 * adds), as a key like "1111100". Trips are compared within a route and a set of weekdays, not a service_id: feeds that
 * give each train its own service_id (Metro-North) or split a day type over several ids otherwise leave every trip
 * with too few others to compare and flag ordinary trips. A service with no calendar rows keeps its own id.
 */
export function serviceWeekdays(gtfs: Partial<Pick<GtfsData, 'calendar' | 'calendarDates'>>): Map<string, string> {
  const bits = new Map<string, boolean[]>();
  const of = (id: string) => { let b = bits.get(id); if (!b) bits.set(id, (b = Array(7).fill(false))); return b; };
  for (const c of gtfs.calendar ?? []) {
    const b = of(c.service_id);
    DAY_FIELDS.forEach((d, i) => { if (String((c as unknown as Record<string, unknown>)[d]) === '1') b[i] = true; });
  }
  for (const d of gtfs.calendarDates ?? []) {
    if (String(d.exception_type) !== '1' || !/^\d{8}$/.test(String(d.date))) continue;
    const ymd = String(d.date);
    const day = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();
    of(d.service_id)[(day + 6) % 7] = true;
  }
  const out = new Map<string, string>();
  for (const [id, b] of bits) if (b.some(Boolean)) out.set(id, `days:${b.map(x => (x ? '1' : '0')).join('')}`);
  return out;
}

export type SpeedFlagInput = Pick<GtfsData, 'trips' | 'stopTimes' | 'stops'> & Partial<Pick<GtfsData, 'routes' | 'frequencies'>>;

/** Intercity and commuter rail: GTFS route_type 2 and the extended railway types 100-199. */
const isRail = (routeType: string | undefined) => { const n = Number(routeType); return n === ROUTE_TYPE.RAIL || (n >= 100 && n < 200); };

/**
 * CIV-3301: an implausible speed between two timed stops of a trip. Stops that share a time are one timing point, so
 * equal times are never flagged on their own; a layover (arrival then a later departure at one stop) is not a leg.
 * Distance is the sum of straight lines from stop to stop, untimed stops included. "Too fast" allows `roundingMinutes` extra for times rounded to the
 * minute; "too slow" needs a leg of at least `tooSlowMinMinutes`.
 */
export function flagTripSpeed(gtfs: SpeedFlagInput, rules: { readonly [K in keyof TripFlagRules['speed']]: number } = TRIP_FLAG_RULES.speed): TripFlag[] {
  const stopAt = new Map(gtfs.stops.map(s => [s.stop_id, { lat: Number(s.stop_lat), lon: Number(s.stop_lon), name: s.stop_name ?? s.stop_id }]));
  const routeType = new Map((gtfs.routes ?? []).map(r => [r.route_id, r.route_type]));
  const tripRoute = new Map(gtfs.trips.map(t => [t.trip_id, t.route_id]));
  const templated = frequencyTripIds(gtfs);
  const flags: TripFlag[] = [];
  for (const [tripId, rows] of stopTimesByTrip(gtfs.stopTimes)) {
    const routeId = tripRoute.get(tripId);
    if (routeId == null) continue;
    const checkSlow = !templated.has(tripId);
    const fastKmh = isRail(routeType.get(routeId)) ? rules.tooFastKmhRail : rules.tooFastKmh;
    rows.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    // Walk timing points: the last stop with a departure time, and the distance travelled since it.
    let from: { stopId: string; time: number; text: string } | null = null;
    let metres = 0, via = 0, prevStop: { lat: number; lon: number } | null = null;
    for (const st of rows) {
      const here = stopAt.get(st.stop_id);
      if (!here || !Number.isFinite(here.lat) || !Number.isFinite(here.lon)) { prevStop = null; continue; }
      if (prevStop) metres += metresBetween(prevStop, here);
      prevStop = here;
      const arr = gtfsTimeToMinutes(st.arrival_time) ?? gtfsTimeToMinutes(st.departure_time);
      const dep = gtfsTimeToMinutes(st.departure_time) ?? arr;
      if (arr == null || dep == null) { via++; continue; }
      if (from && arr > from.time && metres > 0) {
        const minutes = arr - from.time;
        const km = metres / 1000;
        const legText = `trip ${tripId} on route ${routeId}: ${stopAt.get(from.stopId)?.name} at ${from.text} to ${here.name} at ${st.arrival_time || st.departure_time}, ${km.toFixed(1)} km${via ? ` via ${via} untimed stops` : ''} (straight lines stop to stop)`;
        const fastest = km / ((minutes + rules.roundingMinutes) / 60);
        if (fastest > fastKmh) flags.push({ rule: 'speed-too-fast', tripId, routeId, evidence: `${legText} in ${Math.round(minutes)} min: ${Math.round(km / (minutes / 60))} km/h (over ${fastKmh} km/h even with ${rules.roundingMinutes} min more)`, leg: { fromStopId: from.stopId, toStopId: st.stop_id, minutes, km } });
        else if (checkSlow && minutes >= rules.tooSlowMinMinutes && km / (minutes / 60) < rules.tooSlowKmh) flags.push({ rule: 'speed-too-slow', tripId, routeId, evidence: `${legText} in ${Math.round(minutes)} min: ${(km / (minutes / 60)).toFixed(1)} km/h (under ${rules.tooSlowKmh} km/h)` });
      }
      // Equal times stay one timing point: only a later time starts a new leg.
      if (!from || dep > from.time) { from = { stopId: st.stop_id, time: dep, text: st.departure_time || st.arrival_time }; metres = 0; via = 0; }
    }
  }
  return flags;
}

/** Each trip's stop times, in feed order (each caller sorts by stop_sequence). */
function stopTimesByTrip<T extends { trip_id: string }>(stopTimes: readonly T[]): Map<string, T[]> {
  const byTrip = new Map<string, T[]>();
  for (const st of stopTimes) {
    let rows = byTrip.get(st.trip_id);
    if (!rows) byTrip.set(st.trip_id, (rows = []));
    rows.push(st);
  }
  return byTrip;
}

/**
 * CIV-3302: stop times that go backwards within a trip, in stop_sequence order. Times are compared as elapsed minutes
 * from the service day's midnight, so 23:50 then 24:10 runs forward, while 24:10 then 00:15 (an hour past midnight
 * written as if the day had restarted) runs backwards. A stop whose departure is before its own arrival is backwards too.
 */
export function flagTripBackwardsTimes(gtfs: TripFlagInput): TripFlag[] {
  const tripRoute = new Map(gtfs.trips.map(t => [t.trip_id, t.route_id]));
  const flags: TripFlag[] = [];
  for (const [tripId, rows] of stopTimesByTrip(gtfs.stopTimes)) {
    const routeId = tripRoute.get(tripId);
    if (routeId == null) continue;
    rows.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    let prev: { stopId: string; seq: string; time: number; text: string } | null = null;
    for (const st of rows) {
      const arr = gtfsTimeToMinutes(st.arrival_time), dep = gtfsTimeToMinutes(st.departure_time);
      if (arr != null && dep != null && dep < arr) {
        flags.push({ rule: 'times-backwards', tripId, routeId, evidence: `trip ${tripId} on route ${routeId}: stop ${st.stop_id} (sequence ${st.stop_sequence}) departs at ${st.departure_time}, before it arrives at ${st.arrival_time}` });
      }
      const at = arr ?? dep;
      if (at != null && prev && at < prev.time) {
        flags.push({ rule: 'times-backwards', tripId, routeId, evidence: `trip ${tripId} on route ${routeId}: stop ${prev.stopId} (sequence ${prev.seq}) at ${prev.text}, then stop ${st.stop_id} (sequence ${st.stop_sequence}) at ${st.arrival_time || st.departure_time}, ${Math.round(prev.time - at)} min earlier` });
      }
      const last = dep ?? arr;
      if (last != null && (!prev || last >= prev.time)) prev = { stopId: st.stop_id, seq: st.stop_sequence, time: last, text: st.departure_time || st.arrival_time };
    }
  }
  return flags;
}

/**
 * CIV-3532 follow-up: a stop a trip uses that sits far outside the area the agency's own stops cover (rules in
 * TRIP_FLAG_RULES.farStop), such as a placeholder at 0,0 or a stop with its latitude and longitude swapped or a digit
 * lost. One flag a stop, naming the first trip that uses it.
 */
export function flagFarStops(gtfs: SpeedFlagInput, rules: TripFlagRules['farStop'] = TRIP_FLAG_RULES.farStop): TripFlag[] {
  const tripRoute = new Map(gtfs.trips.map(t => [t.trip_id, t.route_id]));
  const firstTrip = new Map<string, string>();
  for (const st of gtfs.stopTimes) if (!firstTrip.has(st.stop_id) && tripRoute.has(st.trip_id)) firstTrip.set(st.stop_id, st.trip_id);
  const used = gtfs.stops
    .filter(s => firstTrip.has(s.stop_id) && String(s.stop_lat ?? '').trim() !== '' && String(s.stop_lon ?? '').trim() !== '')
    .map(s => ({ id: s.stop_id, name: s.stop_name ?? s.stop_id, lat: Number(s.stop_lat), lon: Number(s.stop_lon) }))
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  if (used.length < rules.minStops) return [];
  const centre = { lat: median(used.map(s => s.lat)) ?? 0, lon: median(used.map(s => s.lon)) ?? 0 };
  const km = used.map(s => metresBetween(centre, s) / 1000);
  const sorted = [...km].sort((a, b) => a - b);
  const reach = sorted[Math.min(sorted.length - 1, Math.floor(rules.spreadShare * (sorted.length - 1)))];
  const limit = Math.max(rules.minKm, rules.spreadMultiple * reach);
  const flags: TripFlag[] = [];
  used.forEach((s, i) => {
    if (km[i] < limit) return;
    const tripId = firstTrip.get(s.id)!;
    flags.push({
      rule: 'stop-far-from-area', tripId, routeId: tripRoute.get(tripId)!,
      evidence: `stop ${s.id} (${s.name}) at ${s.lat},${s.lon} is ${Math.round(km[i])} km from the centre of the agency's stops; ${Math.round(rules.spreadShare * 100)}% of its ${used.length} stops lie within ${reach.toFixed(1)} km (first used by trip ${tripId})`,
    });
  });
  return flags;
}
