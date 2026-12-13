/**
 * B4: where and why bunching forms along a route, from the gaps between consecutive vehicles at each stop.
 * Where: the share of gaps under two minutes (bunched) plus gaps over twice the scheduled gap (gapped), stop by stop;
 * bunching forms at the largest step up in that share that stays up for the next few stops (a slow climb with no such step is gradual). Why: which measured things sit at that stretch
 * ("linked to", never "caused by"): uneven departures at the terminal, vehicles standing still, slow running vs the
 * timetable, short turns. Pure functions; scripts/live/live-segment-delay.ts feeds them.
 */
import { median, percentile } from './segmentDelay.js';

import { DEFAULT_CUTOFFS, gapRatioStep, gapStep, type Cutoffs, type StepCounter } from './liveCutoffs.js';
import { BASELINE_STOPS, BUNCHED_GAP_SEC, GRADUAL_CLIMB, isBunchedGap, isLongGap, LIVE_MIN_SAMPLE, RISE, STAYS_UP_M, STAYS_UP_SHARE, STAYS_UP_STOPS } from './rules/live.js';

/** The bunching thresholds live in shared/rules/live.ts (rules move 2). */
export { BASELINE_STOPS, BUNCHED_GAP_SEC, GRADUAL_CLIMB, isBunchedGap, isLongGap, RISE, STAYS_UP_M, STAYS_UP_SHARE, STAYS_UP_STOPS };
/** A stop needs this many gaps before it counts. */
export const MIN_GAPS = LIVE_MIN_SAMPLE;

export interface GapWindow {
  /** Seconds between consecutive vehicles passing the stop, in one (date, band) window. */
  actualGaps: number[];
  /** The timetable's gaps for the same window, seconds. */
  scheduledGaps: number[];
}

export interface StopBunching {
  stopId: string;
  n: number;
  bunchedShare: number;
  gappedShare: number;
  /** bunchedShare + gappedShare: gaps that are not near the timetable's. */
  badShare: number;
  medianGapSec: number | null;
  /** CIV-5237: the timetable's typical (median) gap over the same windows, beside the recorded medianGapSec; null with no scheduled gaps. */
  scheduledMedianGapSec: number | null;
  /** Metres along the route (optional): lets "stays up" look about 1 km ahead as well as 3 stops. */
  alongM?: number;
  /** 90th over 10th percentile of the gaps: how spread out they are. */
  spread: number | null;
}

export type GapKind = 'bunched' | 'gapped' | 'even';

/**
 * CIV-3735: the one verdict on a gap between two vehicles passing the same stop, for the weekly figures (stopBunching) and
 * every "right now" reader (shared/liveNow.ts routeNow, and through it the Live card, Studio and route_now): bunched under
 * the bunched cut-off, too far apart over the gapped factor times the stop's scheduled gap. Seconds; standard cut-offs
 * unless a planner sets their own.
 */
export function stopGapKind(gapSec: number, scheduledSec: number | null | undefined, c: Cutoffs = DEFAULT_CUTOFFS): GapKind {
  if (isBunchedGap(gapSec, c.bunchedWithinMin * 60)) return 'bunched';
  if (isLongGap(gapSec, scheduledSec, c.gappedFactor)) return 'gapped';
  return 'even';
}

export function stopBunching(stopId: string, windows: readonly GapWindow[]): StopBunching {
  let n = 0, bunched = 0, gapped = 0;
  const all: number[] = [], scheduled: number[] = [];
  for (const w of windows) {
    const sched = median(w.scheduledGaps);
    if (w.actualGaps.length) scheduled.push(...w.scheduledGaps);
    for (const g of w.actualGaps) {
      n++; all.push(g);
      const kind = stopGapKind(g, sched);
      if (kind === 'bunched') bunched++;
      else if (kind === 'gapped') gapped++;
    }
  }
  const p10 = percentile(all, 0.1);
  const p90 = percentile(all, 0.9);
  return {
    stopId, n, bunchedShare: n ? bunched / n : 0, gappedShare: n ? gapped / n : 0, badShare: n ? (bunched + gapped) / n : 0,
    medianGapSec: median(all), scheduledMedianGapSec: median(scheduled), spread: p10 && p90 ? p90 / p10 : null,
  };
}

/** Adds a stop's gaps to the counts kept for planners' own cut-offs (CIV-1869): the same gaps stopBunching counts. */
export function addGapCounts(windows: readonly GapWindow[], gaps: StepCounter, ratio: StepCounter): void {
  for (const w of windows) {
    const sched = median(w.scheduledGaps);
    for (const g of w.actualGaps) {
      gaps.add(gapStep(g));
      if (sched != null && sched > 0) ratio.add(gapRatioStep(g, sched));
    }
  }
}

export interface BunchingStretch {
  fromStopId: string;
  toStopId: string;
  /** Rise in bad share from the first stop to the second, in points of 1 (0.08 = 8 points). */
  rise: number;
  fromBadShare: number;
  toBadShare: number;
}

export interface BunchingProfile {
  /** Mean bad share over the first stops with enough gaps (the terminal end). */
  baselineBadShare: number | null;
  /**
   * 'forms': one stretch where the bad share steps up by RISE or more and stays up for the next 3 stops or 1 km.
   * 'gradual': no such step, but the bad share still climbs by GRADUAL_CLIMB or more along the route.
   * 'none': flat. Null when there are too few stops with enough gaps.
   */
  kind: 'forms' | 'gradual' | 'none' | null;
  /** The largest rise that stays up (kind 'forms'), or null. */
  forms: BunchingStretch | null;
  /** The stretch with the largest single rise, whether or not it stays up. */
  biggestRise: BunchingStretch | null;
  /** Highest bad share after the baseline minus the baseline: how far it climbs overall. */
  climb: number | null;
}

/**
 * `stops` in travel order. Stops with fewer than MIN_GAPS gaps are skipped. The full per-stop profile is shown beside this.
 * A stretch touching a terminal (`isTerminal`) is never where bunching forms or rises most: running out of or into a loop
 * is layover and regulation, the same rule as delay build-up (B3).
 */
export function bunchingProfile(stops: readonly StopBunching[], isTerminal: (stopId: string) => boolean = () => false): BunchingProfile {
  const usable = stops.filter(s => s.n >= MIN_GAPS);
  if (usable.length < BASELINE_STOPS + 1) return { baselineBadShare: null, kind: null, forms: null, biggestRise: null, climb: null };
  const baseline = usable.slice(0, BASELINE_STOPS).reduce((a, s) => a + s.badShare, 0) / BASELINE_STOPS;
  const stretchAt = (i: number): BunchingStretch => ({
    fromStopId: usable[i - 1].stopId, toStopId: usable[i].stopId, rise: usable[i].badShare - usable[i - 1].badShare,
    fromBadShare: usable[i - 1].badShare, toBadShare: usable[i].badShare,
  });
  let forms: BunchingStretch | null = null;
  let biggest: BunchingStretch | null = null;
  for (let i = 1; i < usable.length; i++) {
    const s = stretchAt(i);
    if (isTerminal(s.fromStopId) || isTerminal(s.toStopId)) continue;
    if (!biggest || s.rise > biggest.rise) biggest = s;
    if (s.rise < RISE) continue;
    let end = Math.min(usable.length, i + STAYS_UP_STOPS);
    const a0 = usable[i].alongM;
    if (a0 != null) while (end < usable.length && (usable[end - 1].alongM ?? a0) < a0 + STAYS_UP_M) end++;
    const staysUp = usable.slice(i, end).every(f => f.badShare >= s.fromBadShare + STAYS_UP_SHARE * s.rise);
    if (staysUp && (!forms || s.rise > forms.rise)) forms = s;
  }
  const climb = Math.max(...usable.slice(BASELINE_STOPS).map(s => s.badShare)) - baseline;
  const kind = forms ? 'forms' : climb >= GRADUAL_CLIMB ? 'gradual' : 'none';
  return { baselineBadShare: baseline, kind, forms, biggestRise: biggest && biggest.rise > 0 ? biggest : null, climb };
}

/** Evidence near a stretch, from the other analysis blocks. Each is optional: absent means "not measured". */
export interface BunchingEvidence {
  /** Bad share at the terminal (first stop) and the scheduled bad share there is 0 by definition. */
  terminalBadShare: number | null;
  /** Stood-still events per day and total minutes per day over the stretch's own stops (not the stops before it). */
  standStill: { eventsPerDay: number; minutesPerDay: number } | null;
  /** The slowest segment's median running time minus the timetable's, seconds, within the stretch (segments touching a terminal are left out: they include the layover). */
  slowestSegment: { fromStopId: string; toStopId: string; gainedSec: number } | null;
  /** Short-turned trips per day at those stops. */
  shortTurnsPerDay: number | null;
}

export const LINK_TERMINAL_BAD_SHARE = 0.2;
export const LINK_STAND_STILL_EVENTS_PER_DAY = 0.5;
export const LINK_SLOW_SEGMENT_SEC = 30;
export const LINK_SHORT_TURNS_PER_DAY = 0.5;

export type BunchingLinkKind = 'terminal_departures' | 'stood_still' | 'slow_stretch' | 'short_turns';

export interface BunchingLink {
  kind: BunchingLinkKind;
  /** True when the number passes the linking threshold; false rows are shown as "not linked" with their number. */
  linked: boolean;
  value: number | null;
}

/** Which measured things line up with a bunching stretch. "Linked to", never a verdict that it caused the bunching. */
export function bunchingLinks(e: BunchingEvidence): BunchingLink[] {
  return [
    { kind: 'terminal_departures', linked: e.terminalBadShare != null && e.terminalBadShare >= LINK_TERMINAL_BAD_SHARE, value: e.terminalBadShare },
    { kind: 'stood_still', linked: e.standStill != null && e.standStill.eventsPerDay >= LINK_STAND_STILL_EVENTS_PER_DAY, value: e.standStill?.eventsPerDay ?? null },
    { kind: 'slow_stretch', linked: e.slowestSegment != null && e.slowestSegment.gainedSec >= LINK_SLOW_SEGMENT_SEC, value: e.slowestSegment?.gainedSec ?? null },
    { kind: 'short_turns', linked: e.shortTurnsPerDay != null && e.shortTurnsPerDay >= LINK_SHORT_TURNS_PER_DAY, value: e.shortTurnsPerDay },
  ];
}

/** One stop's row of the gaps-through-the-day chart: m = minutes after the service day's start, g = the gap (s), s = the timetable's typical gap in that stretch (s). */
export interface StopGapsRow { m: number[]; g: number[]; s: number[] }

/**
 * The gaps-through-the-day chart (B4) for one stop: every measured gap on the good-recording days only (CIV-318: every
 * Live figure counts only good days), or null when those days hold fewer than MIN_GAPS gaps. `dayStart` gives a service
 * date's start in epoch seconds.
 */
export function stopGapsRow(
  windows: readonly (GapWindow & { date: string; actualAt?: number[] })[], good: ReadonlySet<string>, dayStart: (date: string) => number,
): StopGapsRow | null {
  const wins = windows.filter(w => good.has(w.date) && w.actualAt);
  if (wins.reduce((n, w) => n + w.actualGaps.length, 0) < MIN_GAPS) return null;
  const row: StopGapsRow = { m: [], g: [], s: [] };
  for (const w of wins) {
    const sched = Math.round(median(w.scheduledGaps) ?? 0);
    const start = dayStart(w.date);
    w.actualGaps.forEach((g, i) => { row.m.push(Math.round((w.actualAt![i] - start) / 60)); row.g.push(Math.round(g)); row.s.push(sched); });
  }
  return row;
}
