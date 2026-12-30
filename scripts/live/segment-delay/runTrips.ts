// Part of scripts/live/live-segment-delay.ts (CIV-7398): which timetable trip, on which service day, each run of a bus is on. Decided here only,
// once per run, before anything is measured.
import type { PositionSample } from '../../../shared/segmentDelay.js';
import { feedForDate, prefixedId } from '../live-gtfs-feeds.js';
import { FEEDS, MAX_DELAY_SEC, local, prevDate, serviceDateOf, serviceDayStart } from './setup.js';
import { excludedSpans, excludedTripIds, pieceHeads, rawTripIdOf, timesByTrip, tripById } from './gtfs.js';

/** A bus silent for longer than this starts a new run. */
const RUN_GAP_SEC = 600;

/** A run's trip and service date. `number` is the trip's as the live feed knows it: its first piece's, where the timetable writes it in pieces. */
export interface RunTrip { tripId: string; date: string; number: string }
type DayTrip = RunTrip & { span: { from: number; to: number } | null };

/** The trip a number means in a date's own timetable (all its pieces are one trip), or null. */
function tripOn(date: string, raw: string): DayTrip | null {
  const feed = feedForDate(FEEDS, date), id = prefixedId(FEEDS, feed, raw), tripId = pieceHeads.get(id) ?? id;
  const trip = tripById.get(tripId), rows = timesByTrip.get(tripId);
  if (!trip && !excludedTripIds.has(tripId)) return null;
  return { tripId, date, number: trip && tripId !== id ? rawTripIdOf(trip) : raw, span: rows?.length ? { from: rows[0].dep, to: rows[rows.length - 1].arr } : excludedSpans.get(tripId) ?? null };
}

/**
 * #1858: where the timetable doesn't change, a run's service date comes from its own trip, not the clock alone. A trip timetabled before the
 * service-day end (the TTC's first 501/504 cars at 03:51) belongs to the day it starts. Of the clock's local date and the day before, take the one
 * that puts the trip's scheduled start nearest the run's first report.
 */
function nearestDate(t: number, trip: DayTrip): string {
  const today = local(t).date, start = timesByTrip.get(trip.tripId)?.[0]?.dep;
  if (start == null) return serviceDateOf(t);
  const off = (d: string) => Math.abs(serviceDayStart(d) + start - t);
  return off(today) <= off(prevDate(today)) ? today : prevDate(today);
}

/**
 * The rule for a morning the timetable changes (Strategy, 2026-12-30, CIV-7398): a report can belong to last night's service day or today's, and each
 * day is read only in the timetable that covers it. The bus is on the trip with its number, on the day whose times are nearest: zero while the trip
 * is timed to be running, else the time to its start or end; with both running, the nearer start; a tie is last night's. If a trip's times are nearest
 * on a day its own timetable doesn't cover, the bus isn't on it. A bus not in service goes by the same steps; without times in the file, it gives way
 * only to a passenger trip at most MAX_DELAY_SEC from the report. Once today's service day has begun, last night's trip counts only if it was timed to
 * end no more than MAX_DELAY_SEC before. With neither, the bus is on no trip.
 */
function onChangeMorning(t: number, raw: string, today: string): RunTrip | null {
  const lastNight = prevDate(today), begun = serviceDateOf(t) === today;
  const since = (d: string, sec: number) => t - serviceDayStart(d) - sec;
  const off = (d: string, s: { from: number; to: number }) => Math.max(0, -since(d, s.from), since(d, s.to));
  const candidates = [tripOn(lastNight, raw), tripOn(today, raw)].filter((c): c is DayTrip => {
    if (!c) return false;
    // No times to weigh: it stays, whatever the hour, and gives way only below.
    if (!c.span) return true;
    // A trip nearer the bus on the day its timetable doesn't cover (last night's 4 AM trip, for a bus out at 4 AM today) isn't this bus's.
    if (off(c.date === today ? lastNight : today, c.span) < off(c.date, c.span)) return false;
    return c.date === today || !begun || since(lastNight, c.span.to) <= MAX_DELAY_SEC;
  });
  if (candidates.length < 2) return candidates[0] ?? null;
  const [a, b] = candidates;
  // One of them has no times in the file (a bus not in service): the other is the bus's only while it could be out.
  if (!a.span || !b.span) {
    const [timed, untimed] = a.span ? [a, b] : [b, a];
    return timed.span && off(timed.date, timed.span) <= MAX_DELAY_SEC ? timed : untimed;
  }
  const away = off(a.date, a.span), byTimes = away - off(b.date, b.span);
  if (byTimes || away) return byTimes <= 0 ? a : b;
  return Math.abs(since(a.date, a.span.from)) <= Math.abs(since(b.date, b.span.from)) ? a : b;
}

function tripFor(t: number, raw: string): RunTrip {
  const today = local(t).date, before = feedForDate(FEEDS, prevDate(today));
  // With one timetable loaded nothing changes, not even the morning after its last day.
  if (FEEDS.length > 1 && before && before !== feedForDate(FEEDS, today)) return onChangeMorning(t, raw, today) ?? { tripId: prefixedId(FEEDS, null, raw), date: serviceDateOf(t), number: raw };
  const trip = tripOn(today, raw);
  return trip ? { ...trip, date: nearestDate(t, trip) } : { tripId: prefixedId(FEEDS, feedForDate(FEEDS, today), raw), date: serviceDateOf(t), number: raw };
}

export interface Report { vehicle: string; raw: string; sample: PositionSample }
/**
 * Splits each bus's reports into runs and decides each run's trip at its first report. The run goes on, whatever the clock, while the bus reports the
 * same number or another piece of the same trip with no longer silence. `trips` is every report's run, in the order given; `starts` each run's first report.
 */
export function tripsOfRuns(reports: readonly Report[]): { trips: RunTrip[]; starts: Map<PositionSample, RunTrip> } {
  const trips = new Array<RunTrip>(reports.length), starts = new Map<PositionSample, RunTrip>(), byVehicle = new Map<string, number[]>();
  reports.forEach((r, i) => { (byVehicle.get(r.vehicle) ?? byVehicle.set(r.vehicle, []).get(r.vehicle)!).push(i); });
  for (const own of byVehicle.values()) {
    let open: { trip: RunTrip; raws: Set<string>; last: number }[] = [];
    for (const i of own.sort((a, b) => reports[a].sample.t - reports[b].sample.t)) {
      const { raw, sample } = reports[i];
      open = open.filter(o => sample.t - o.last <= RUN_GAP_SEC);
      let run = open.find(o => o.raws.has(raw)) ?? open.find(o => tripOn(o.trip.date, raw)?.tripId === o.trip.tripId);
      if (!run) { open.push(run = { trip: tripFor(sample.t, raw), raws: new Set(), last: sample.t }); starts.set(sample, run.trip); }
      run.raws.add(raw); run.last = sample.t; trips[i] = run.trip;
    }
  }
  return { trips, starts };
}
