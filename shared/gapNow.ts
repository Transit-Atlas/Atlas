/**
 * CIV-7338 (Atlas-Internal#2310): the longest wait around one minute of the day, for questions asked about "now".
 * A part of the day's figure is its typical wait: at 10:25 PM, "every 30 min" for 7 to 11 PM can stand beside a route whose last bus has left.
 * Read from the rows' own hourly gaps (Strategy, 2026-12-25: every stop's times take 6 to 9 s more at the TTC). A gap is saved under the hour it
 * starts in, so the hour before counts too, or the closest earlier hour with a bus: at 10:25, buses at 9:50 and 10:40 are a 50-minute gap saved under 9 PM.
 */
type GapRow = { directionId?: unknown; headsign?: string | null; maxGapByHour?: Record<string, number | null> | null; departuresByHour?: Record<string, number> | null; departureSpan?: { first: number; last: number } | null };

export interface GapNow {
  directionId: unknown;
  headsign: string | null;
  /** The longest gap that starts in this hour or in the last hour before it with a bus; null where this hour has none. */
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
    while (h > 0 && at(h) == null && row.departureSpan != null && row.departureSpan.first < h * 60) h--;
    const before = at(h);
    const gap = thisHour == null ? null : Math.max(thisHour, before ?? 0);
    const read: GapNow = { directionId: row.directionId, headsign: row.headsign ?? null, gap, from: (before == null ? hour : h) * 60, to: (hour + 1) * 60, thisHour, before, first: row.departureSpan?.first ?? null, last: row.departureSpan?.last ?? null };
    const key = String(row.directionId ?? '');
    const held = best.get(key);
    if (!held || (read.gap ?? Infinity) < (held.gap ?? Infinity) || (read.gap == null && held.gap == null && (read.last ?? 0) > (held.last ?? 0))) best.set(key, read);
  }
  return [...best.values()].sort((a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity));
}

/** The gap a minute falls in, or the next one where that's longer: one short gap can be luck. Null before the first of the day's times and after the last. */
export function longerOfTwoGaps(times: readonly number[], minute: number): number | null {
  const i = times.findIndex(t => t > minute);
  if (i < 1) return null;
  return Math.max(times[i] - times[i - 1], i + 1 < times.length ? times[i + 1] - times[i] : 0);
}
