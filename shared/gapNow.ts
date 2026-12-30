import { totalDepartures } from './combinedService';

/**
 * CIV-7338 (Atlas-Internal#2310): the longest wait around one minute of the day, for questions asked about "now".
 * A part of the day's figure is its typical wait: at 10:25 PM, "every 30 min" for 7 to 11 PM can stand beside a route whose last bus has left.
 * Read from the rows' own hourly gaps (Strategy, 2026-12-25: every stop's times take 6 to 9 s more at the TTC). A gap is saved under the hour it
 * starts in, so the hour before counts too, or the closest earlier hour with a bus: at 10:25, buses at 9:50 and 10:40 are a 50-minute gap saved under 9 PM.
 */
type GapRow = { directionId?: unknown; headsign?: string | null; maxGapByHour?: Record<string, number | null> | null; departuresByHour?: Record<string, number> | null; departureSpan?: RowSpan | null };
/** `first` is left out where buses are already running when the row's hours begin (168 of the CTA's 401 weekday rows); `last` the same way where they run on past them; `gaps` are its breaks in service. */
type RowSpan = { first?: number | null; last?: number | null; gaps?: ReadonlyArray<readonly [number, number]> };
const startOf = (span: RowSpan) => span.first ?? 0;
const endOf = (span: RowSpan) => span.last ?? Infinity;

export interface GapNow {
  directionId: unknown;
  headsign: string | null;
  /** The longest gap that starts in this hour or in the last hour before it with a bus; null where this hour has none, or its last bus has left or its first is still to come. */
  gap: number | null;
  /** The clock hours the gap was read over, in minutes of the service day. */
  from: number;
  to: number;
  /** This hour's gap alone, and the one before's. */
  thisHour: number | null;
  before: number | null;
  first: number | null;
  last: number | null;
}

/** One reading per direction, from the row whose wait is the shortest there; the shortest direction first. */
export function gapsNow(rows: readonly GapRow[], minute: number): GapNow[] {
  const hour = Math.floor(minute / 60);
  const best = new Map<string, GapNow>();
  for (const row of rows) {
    const at = (h: number) => row.maxGapByHour?.[h] ?? null;
    const thisHour = at(hour);
    let h = hour - 1;
    while (h > 0 && at(h) == null && row.departureSpan != null && startOf(row.departureSpan) < h * 60) h--;
    const before = at(h);
    // A gap saved under this hour is no wait once the last bus has left, before the first, or in a break (the CTA Purple Line's Howard trains, none from 2:19 to 6:52 PM).
    const running = row.departureSpan == null || (startOf(row.departureSpan) <= minute && endOf(row.departureSpan) > minute && !row.departureSpan.gaps?.some(([from, to]) => from < minute && minute < to));
    const gap = thisHour == null || !running ? null : Math.max(thisHour, before ?? 0);
    const read: GapNow = { directionId: row.directionId, headsign: row.headsign ?? null, gap, from: (before == null ? hour : h) * 60, to: (hour + 1) * 60, thisHour, before, first: row.departureSpan?.first ?? null, last: row.departureSpan?.last ?? null };
    const key = String(row.directionId ?? '');
    const held = best.get(key);
    if (!held || (read.gap ?? Infinity) < (held.gap ?? Infinity) || (read.gap == null && held.gap == null && (read.last ?? 0) > (held.last ?? 0))) best.set(key, read);
  }
  return [...best.values()].sort((a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity));
}

/**
 * Whether a direction's service ends in this clock hour, or stops for over an hour in the next. Its saved gap can't be trusted for "now" there: at the figure's
 * own stop the last bus may have left (CTA 112, Sunday 10:25 PM). Service just starting is left alone: at 6:30 AM that is a third of the TTC's routes, 2 s more.
 */
export const serviceEndsSoon = (rows: readonly GapRow[], directionId: string, minute: number): boolean => {
  const hour = Math.floor(minute / 60), own = rows.filter(r => String(r.directionId ?? '') === directionId && r.departureSpan != null);
  if (!own.length) return false;
  const first = Math.min(...own.map(r => startOf(r.departureSpan!))), last = Math.max(...own.map(r => endOf(r.departureSpan!)));
  if (first <= minute && last > minute && last < (hour + 1) * 60) return true;
  // Regina 16, weekday 8:30 AM: every 30 min until 8:57, then none until 3:01 PM, saved under 9 AM.
  const next = own.map(r => r.maxGapByHour?.[hour + 1]).filter((g): g is number => g != null);
  return next.length > 0 && Math.min(...next) > 60;
};

/** The gap a minute falls in, or the next one where that's longer: one short gap can be luck. Null before the first of the day's times and after the last. */
export function longerOfTwoGaps(times: readonly number[], minute: number): number | null {
  const i = times.findIndex(t => t > minute);
  if (i < 1) return null;
  return Math.max(times[i] - times[i - 1], i + 1 < times.length ? times[i + 1] - times[i] : 0);
}

/**
 * TTC 506 westbound, weekday 12:10 AM: its High Park row ends at 8:58 PM, when the first stop changes, and a two-trip short turn's last streetcar left at
 * 10:45 PM, while streetcars run every 10 min until 1:39 AM. So where no row has a wait and the direction's own trips still do, the rows can't speak for it.
 */
export const rowsMissService = (fromRows: number | null, fromStarts: number | null): boolean => fromRows == null && fromStarts != null;

/** Where most of a direction's trips go: the headsign of its row with the most departures, never a short turn's. */
export function busiestHeadsign(rows: readonly GapRow[], directionId: string): string | null {
  const trips = (r: GapRow) => totalDepartures(Object.values(r.departuresByHour ?? {}));
  return rows.filter(r => String(r.directionId) === directionId && r.headsign).sort((a, b) => trips(b) - trips(a))[0]?.headsign ?? null;
}
