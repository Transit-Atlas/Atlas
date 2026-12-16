/**
 * CIV-4070 M2: the slowest stretches of a route, or of a whole recorded network, from Live's Speed files (shared/liveSpeed.ts,
 * written by Studio's Live run). One ranking for the MCP's route_speed and network_slow_spots and for Studio's slowest
 * stretches (M3), so both say the same thing. Weekday figures only: the Speed method counts weekdays.
 */
import { LIVE_PERIOD_KEYS, type LivePeriodKey } from './rules/periods.js';
import { SPEED_MINIMUMS } from './rules/live.js';
import { metresText } from './unitText.js';
import { STUDIO_LIVE_PENDING } from './liveWording.js';
import type { SpeedStretchSummary } from './liveSpeed.js';

/** A Speed file's stretch as the ranking reads it: the summary plus the stop names Live's run adds. */
export type RankableStretch = SpeedStretchSummary & { fromName?: string; toName?: string };

export interface SlowStretch {
  directionId: number;
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  metres: number;
  /** The part of the day the figure is for. */
  period: LivePeriodKey;
  kmh: number;
  trips: number;
  weekdays: number;
  /** CIV-4074: in the same part of the day, average minutes per trip stood still between stops and the share of trips that did (STUCK_TIME); absent where the file has none. */
  stuck?: { minPerTrip: number; share: number; redLightShare?: number };
}

/** The weekdays reason for a given minimum (CIV-4488: a demo minimum, speedMinWeekdays, says its own number). */
export function speedFewWeekdaysText(minWeekdays: number): string { return `recorded on fewer than ${minWeekdays} weekdays`; }

/** Why a stretch, or one part of the day on it, has no figure: the plain words, from the one set of minimums. */
export const SPEED_NOT_MEASURED_TEXT = {
  length: `shorter than ${metresText(SPEED_MINIMUMS.stretchM)}`,
  weekdays: speedFewWeekdaysText(SPEED_MINIMUMS.weekdays),
  trips: `fewer than ${SPEED_MINIMUMS.trips} recorded weekday trips`,
  slot: `fewer than ${SPEED_MINIMUMS.tripsPerSlot} recorded trips in this part of the day`,
  // CIV-5053: a line-end stretch (CIV-4234's settled words); the slowest lists leave these out before any reason is read.
  lineEnd: STUDIO_LIVE_PENDING.slowestLineEndNote,
} as const;

const nameOf = (s: RankableStretch, which: 'from' | 'to') => (which === 'from' ? s.fromName ?? s.fromStopId : s.toName ?? s.toStopId);

/**
 * A stretch's figure for one part of the day, or, with none given, its slowest measured part of the day (ties go to the
 * earlier part). Null when it has no figure there.
 */
export function stretchFigure(s: RankableStretch, period?: LivePeriodKey | null): SlowStretch | null {
  if (s.notMeasured) return null;
  const keys = period ? [period] : LIVE_PERIOD_KEYS;
  let best: LivePeriodKey | null = null;
  for (const k of keys) {
    const v = s.kmh[k];
    if (v == null) continue;
    if (best == null || v < (s.kmh[best] as number)) best = k;
  }
  if (best == null) return null;
  return {
    directionId: s.directionId, fromStopId: s.fromStopId, toStopId: s.toStopId,
    fromName: nameOf(s, 'from'), toName: nameOf(s, 'to'), metres: s.metres,
    period: best, kmh: s.kmh[best] as number, trips: s.trips[best] ?? 0, weekdays: s.weekdays,
    ...(s.stuck?.[best] ? { stuck: { minPerTrip: s.stuck[best]!.minPerTrip, share: s.stuck[best]!.share, ...(s.stuck[best]!.redLightShare ? { redLightShare: s.stuck[best]!.redLightShare } : {}) } } : {}),
  };
}

/**
 * CIV-4234 (#2199; Ryan, 2026-12-07, picked 1: "Slow spots leave out any stretch that starts or ends at a line's first or
 * last stop"): vehicles wait at a line's ends, so those stretches read slow whatever the street does. A line's ends, per
 * direction, are read from the route's own stretches: a stop a stretch leaves from but none arrives at is a first stop, and
 * one a stretch arrives at but none leaves from is a last stop. Every stretch counts, with a figure or not.
 */
export function lineEndStops(stretches: readonly Pick<RankableStretch, 'directionId' | 'fromStopId' | 'toStopId'>[]): Set<string> {
  const from = new Set<string>(), to = new Set<string>();
  for (const s of stretches) { from.add(`${s.directionId}|${s.fromStopId}`); to.add(`${s.directionId}|${s.toStopId}`); }
  return new Set([...[...from].filter(k => !to.has(k)), ...[...to].filter(k => !from.has(k))]);
}

/** CIV-4234: whether a stretch starts or ends at one of the line ends lineEndStops found. */
export const touchesLineEnd = (s: Pick<RankableStretch, 'directionId' | 'fromStopId' | 'toStopId'>, ends: ReadonlySet<string>): boolean =>
  ends.has(`${s.directionId}|${s.fromStopId}`) || ends.has(`${s.directionId}|${s.toStopId}`);

/**
 * CIV-4234: a route's stretches with any that starts or ends at a line end left out. CIV-5937: the ends are found from every
 * stretch of the route; a list holding only some of them (the network file's measured ones) passes the route's own `ends`.
 */
export function awayFromLineEnds<T extends RankableStretch>(stretches: readonly T[], ends: ReadonlySet<string> = lineEndStops(stretches)): T[] {
  return stretches.filter(s => !touchesLineEnd(s, ends));
}

/** Slowest first; equal speeds keep the stretch with more trips first, then route order. */
export function slowestFirst<T extends { kmh: number; trips: number }>(rows: readonly T[]): T[] {
  return rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.kmh - b.r.kmh || b.r.trips - a.r.trips || a.i - b.i).map(x => x.r);
}

/** A route's measured stretches, slowest first, and the ones with no figure and why; stretches at a line end are left out (CIV-4234). */
export function rankRouteStretches(stretches: readonly RankableStretch[], period?: LivePeriodKey | null, minWeekdays?: number): {
  slowest: SlowStretch[];
  notMeasured: Array<{ directionId: number; fromName: string; toName: string; reason: string }>;
  atLineEnds: number;
} {
  const measured: SlowStretch[] = [];
  const notMeasured: Array<{ directionId: number; fromName: string; toName: string; reason: string }> = [];
  const kept = awayFromLineEnds(stretches);
  for (const s of kept) {
    const fig = stretchFigure(s, period);
    if (fig) { measured.push(fig); continue; }
    notMeasured.push({
      directionId: s.directionId, fromName: nameOf(s, 'from'), toName: nameOf(s, 'to'),
      reason: s.notMeasured === 'weekdays' && minWeekdays != null ? speedFewWeekdaysText(minWeekdays) : SPEED_NOT_MEASURED_TEXT[s.notMeasured ?? 'slot'],
    });
  }
  return { slowest: slowestFirst(measured), notMeasured, atLineEnds: stretches.length - kept.length };
}

/** Across routes: every measured stretch with its route, slowest first, leaving out stretches at a line end (CIV-4234). */
export function rankNetworkStretches<R>(routes: ReadonlyArray<{ route: R; stretches: readonly RankableStretch[]; lineEnds?: readonly string[] }>, period?: LivePeriodKey | null): Array<SlowStretch & { route: R }> {
  const rows: Array<SlowStretch & { route: R }> = [];
  for (const { route, stretches, lineEnds } of routes) {
    for (const s of awayFromLineEnds(stretches, lineEnds ? new Set(lineEnds) : undefined)) {
      const fig = stretchFigure(s, period);
      if (fig) rows.push({ ...fig, route });
    }
  }
  return slowestFirst(rows);
}
