/**
 * The route strip's rules, kept apart from the drawing so they can be tested: the colour steps, the short label for a
 * stop, which stops get a label without labels overlapping, the screen-reader summary, and how a direction is read
 * from the Live analysis file (v3).
 */
import { directionLabel, type DashboardBand, type LiveV3, type UncertainStart } from '../../../../shared/liveDashboard';
import { tidyStopName } from '../../../../shared/liveStopName';
import { minutesText, tenth } from '../../../../shared/liveFormat';
import { BUNCHING_LABEL, DELAY_LEGEND_TITLE, DELAY_STARTS_LABEL, DELAY_NOT_MEASURED, DELAY_STEP_LABELS, EARLY_STEP_LABEL, LATE_LABEL, LESS_EXACT_LABEL, NOT_MEASURED_LABEL, NOT_MEASURED_VALUE, USUALLY_ON_TIME, bunchedAndLong, bunchTotalParts, lateShareText, usuallyOffBy, BUNCHING_FORMS_LABEL } from '../../../../shared/liveWording';
import { countOf } from '../../../../shared/overflowText';
import { DEPARTURES_COLUMN, LIVE_LESS_EXACT_HERE, STOP_COLUMN } from '../../../../shared/noticeCopy';
import { percentText } from '../../../../shared/numberText';
import { LIVE_MIN_SAMPLE } from '../../../../shared/rules/live';

export type RouteStripMode = 'delay' | 'bunching';

export interface RouteStripStop {
  stopId: string;
  /** Full stop name: shown on hover and in the table. */
  name: string;
  /** Typical delay at this stop, minutes (negative is early). Null when not measured. */
  delayMin: number | null;
  /** Share of departures 5.5+ min late (0-1). */
  lateShare: number | null;
  /** Share of gaps that are too short or too long (0-1). Null when not measured. */
  bunchingShare: number | null;
  /** The two parts of `bunchingShare`: gaps under 2 min (bunched) and over twice the scheduled gap (too long). */
  bunchedShare?: number | null;
  gappedShare?: number | null;
  /** Departures measured here (the delay figures). */
  n: number;
  /** Gaps measured here (the bunching figures). Defaults to `n`. */
  bunchingN?: number;
  /** Measured poorly here (for example the 510's Union Station tunnel): drawn hatched and called less exact. */
  uncertain?: boolean;
  /** False where the timetable's time is only approximate (not a timepoint; on the TTC, every stop but the trip ends). */
  timepoint?: boolean;
}

/** A marked stretch, by the stop ids at its two ends. */
export interface RouteStripStretch {
  fromStopId: string;
  toStopId: string;
}

/** 'early': the delay track's step for cars that typically leave 1+ min early (CIV-283). */
export type Step = 'early' | 0 | 1 | 2;

/** Delay steps: under 1 min is on time, 1 up to 3 min is a little late, 3 and more is late (the legend's own words), judged on the minutes as shown. */
export const DELAY_STEP_LIMITS = [1, 3] as const;
/** A typical departure this many minutes early or more is its own (blue) step, not "on time". */
export const EARLY_STEP_MIN = 1;
/** The early step's legend label (Ryan, CIV-1075 E22: "ahead", as in the Ahead definition). */
export { EARLY_STEP_LABEL };
/** Bunching steps: share of gaps too short or too long. */
export const BUNCHING_STEP_LIMITS = [0.15, 0.25] as const;
export const MIN_N = LIVE_MIN_SAMPLE;

export const STEP_LABELS: Record<RouteStripMode, readonly [string, string, string]> = {
  delay: DELAY_STEP_LABELS,
  bunching: [`Under ${percentText(BUNCHING_STEP_LIMITS[0])}`, `${Math.round(BUNCHING_STEP_LIMITS[0] * 100)}–${percentText(BUNCHING_STEP_LIMITS[1])}`, `${percentText(BUNCHING_STEP_LIMITS[1])} or more`],
};
export const LEGEND_TITLE: Record<RouteStripMode, string> = {
  delay: DELAY_LEGEND_TITLE,
  bunching: BUNCHING_LABEL,
};
/** The words both strips (RouteStrip, BranchStrip) write, kept in one place so the two cannot drift apart (CIV-1160). */
/** A track's name in its hover and screen-reader text. */
export const TRACK_NAME: Record<RouteStripMode, string> = { delay: 'Delay', bunching: BUNCHING_LABEL };
/** The screen-reader table's caption: "Eastbound: delay and bunching at each stop". */
export const stripTableCaption = (label: string): string => `${label}: delay and bunching at each stop`;
/** The screen-reader table's column headers. */
export const STRIP_COLUMNS = { stop: STOP_COLUMN, delay: DELAY_LEGEND_TITLE, late: LATE_LABEL, bunch: 'Gaps off', n: DEPARTURES_COLUMN } as const;
/** A table cell or hover value with nothing measured. */
export const NOT_MEASURED_CELL = NOT_MEASURED_VALUE;
/** The phone list's switch between key stops and every stop. */
export const SHOW_KEY_STOPS = 'Show key stops only';
export const showAllStopsText = (n: number): string => `Show all ${countOf(n, 'stop')}`;
/** CIV-6092: the vehicle card strip's fold-back words, paired with showAllStopsText; it folds to the last few stops left, not to key stops. */
export const SHOW_FEWER_STOPS = 'Show fewer stops';
/** What a screen reader calls the strip. */
export const STRIP_ROLE = 'route strip';
/** The legend's extra keys. */
export const LESS_EXACT = LESS_EXACT_LABEL;
export const fewerThanText = (minN: number): string => `Fewer than ${minN} departures or gaps`;
export const NOT_MEASURED_KEY = NOT_MEASURED_LABEL;
/** A bunching value in the hover: "12% of gaps off". */
export const gapsOffText = (pct: string): string => `${pct} of gaps off`;

/** Words after a legend's last step (E23: "25% or more of gaps"). */
export const LEGEND_LAST_STEP_TAIL: Partial<Record<RouteStripMode, string>> = { bunching: ' of gaps' };

/** The colour token for a step. The values live in styles/index.css, with their dark and colour-vision versions. */
export const stepColor = (mode: RouteStripMode, step: Step) => `var(--strip-${mode}-${step})`;

/** The steps a track's legend lists, in order: the delay track adds the early step first. */
export const legendSteps = (mode: RouteStripMode): readonly Step[] => (mode === 'delay' ? ['early', 0, 1, 2] : [0, 1, 2]);
export const stepLabel = (mode: RouteStripMode, step: Step): string => (step === 'early' ? EARLY_STEP_LABEL : STEP_LABELS[mode][step]);

/** The stop's value in this mode, or null when it was not measured. */
export function stopValue(stop: RouteStripStop, mode: RouteStripMode): number | null {
  if (mode === 'delay') return stop.n > 0 ? stop.delayMin : null;
  return stopN(stop, mode) > 0 ? stop.bunchingShare : null;
}

export function stopN(stop: RouteStripStop, mode: RouteStripMode): number {
  return mode === 'bunching' ? stop.bunchingN ?? stop.n : stop.n;
}

/** A stop measured fewer than `minN` times (but at least once) is drawn faded: too few trips for a firm figure. */
export function isFadedStop(stop: RouteStripStop, mode: RouteStripMode, minN: number): boolean {
  return stopN(stop, mode) > 0 && stopN(stop, mode) < minN;
}

export function stepFor(mode: RouteStripMode, value: number | null): Step | null {
  if (value == null || !Number.isFinite(value)) return null;
  // One rounding for the colour and the words: the figure as shown (tenth of a minute, whole percent), so a stop that reads
  // "1 min late" is never grey and one that reads "3 min late" is never amber.
  const r = mode === 'delay' ? Math.round(value * 10) / 10 : Math.round(value * 100) / 100;
  if (mode === 'delay' && r <= -EARLY_STEP_MIN) return 'early';
  const [a, b] = mode === 'delay' ? DELAY_STEP_LIMITS : BUNCHING_STEP_LIMITS;
  return r < a ? 0 : r < b ? 1 : 2;
}

/**
 * A stop's step on this track. Early is shown only where the timetable really schedules a time (timepoints): elsewhere
 * its times are approximate, so leaving before them is not early running and reads as on time (live-timepoint-method).
 */
export function stopStep(stop: RouteStripStop, mode: RouteStripMode): Step | null {
  const step = stepFor(mode, stopValue(stop, mode));
  return step === 'early' && stop.timepoint === false ? 0 : step;
}

/** "3.1 min late", "2 min early", "on time": the shared minutes format (CIV-1160 question 5). */
export function delayText(min: number): string {
  if (Math.abs(min) < 0.05) return 'on time';
  return `${minutesText(Math.abs(min))} ${min > 0 ? 'late' : 'early'}`;
}

/** Rough width of a label in px at 12px Inter, capped at `maxPx` (longer labels wrap onto more lines, see labelLines). */
export function labelWidth(text: string, maxPx = 120): number {
  return Math.min(maxPx, Math.ceil(text.length * 6.4) + 4);
}

/** How many lines a label takes when wrapped at `maxPx` (rough: words do not split evenly, so allow a little slack). */
export function labelLines(text: string, maxPx = 120): number {
  return Math.max(1, Math.ceil((Math.ceil(text.length * 6.4) + 4) / (maxPx - 12)));
}


/**
 * CIV-3679: whether label `i`, at `span(i)`, keeps at least `gap` from every label already placed. One rule for the
 * route strip's stop labels (pickLabels) and the branch strip's (BranchStrip fitLabels).
 */
export function labelFits(span: (i: number) => [number, number], placed: readonly number[], gap: number, i: number): boolean {
  const [a, b] = span(i);
  return placed.every(j => { const [c, d] = span(j); return b + gap <= c || d + gap <= a; });
}

/**
 * Which stops get a label: the two terminals, then the ends of the marked stretches, then `majors` evenly spaced
 * stops (moved to a neighbour when the even spot would overlap). Labels never overlap, and none goes past the edges:
 * the first is left-aligned at the start and the last right-aligned at the end. Returns stop indexes in order.
 */
export function pickLabels({ xs, widths, width, priority = [], majors = 5, gap = 10 }: {
  xs: readonly number[];
  widths: readonly number[];
  width: number;
  priority?: readonly number[];
  majors?: number;
  gap?: number;
}): number[] {
  const n = xs.length;
  if (n === 0) return [];
  const last = n - 1;
  const span = (i: number): [number, number] => {
    if (i === 0) return [0, widths[i]];
    if (i === last) return [width - widths[i], width];
    const l = Math.max(0, Math.min(width - widths[i], xs[i] - widths[i] / 2));
    return [l, l + widths[i]];
  };
  const placed: number[] = [];
  const tryAdd = (i: number) => {
    if (i < 0 || i > last || placed.includes(i) || !labelFits(span, placed, gap, i)) return false;
    placed.push(i);
    return true;
  };
  tryAdd(0);
  tryAdd(last);
  for (const i of priority) tryAdd(i);
  for (let k = 1; k <= majors; k++) {
    const target = Math.round((k * last) / (majors + 1));
    nearestFree(target, tryAdd);
  }
  return placed.sort((a, b) => a - b);
}

/** CIV-5587: the spots tried around a target, nearest first (the target, then one either side, then two). */
export const NEAREST_OFFSETS = [0, 1, -1, 2, -2] as const;
/** The first spot around `target`, nearest first, that `tryAdd` takes; false when none does. */
export function nearestFree(target: number, tryAdd: (i: number) => boolean): boolean {
  return NEAREST_OFFSETS.some(d => tryAdd(target + d));
}

/**
 * The stops named on the compact phone strip: both ends, the marked stretch's ends, and about `majors` stops spread
 * evenly between, preferring a station or loop within two stops of each even spot. Sorted, no repeats.
 */
export function keyStops(stops: readonly RouteStripStop[], stretch: { from: number; to: number } | null, majors = 5): number[] {
  const last = stops.length - 1;
  if (last < 0) return [];
  const keep = new Set<number>([0, last]);
  if (stretch) { keep.add(stretch.from); keep.add(stretch.to); }
  const major = (i: number) => /\b(station|loop)\b/i.test(stops[i]?.name ?? '');
  for (let k = 1; k <= majors; k++) {
    const target = Math.round((k * last) / (majors + 1));
    const near = NEAREST_OFFSETS.map(d => target + d).filter(i => i > 0 && i < last);
    const pick = near.find(major) ?? near[0];
    // Skip a spot right next to a stop already named, so names never sit on adjacent rows.
    if (pick != null && ![...keep].some(j => Math.abs(j - pick) < 2)) keep.add(pick);
  }
  return [...keep].sort((a, b) => a - b);
}

export interface StretchSpan {
  kind: 'delaysStart' | 'bunchingForms';
  label: string;
  from: number;
  to: number;
}

/** Index range of a marked stretch in the stop list, or null when either end is not on it. */
export function stretchSpan(stops: readonly RouteStripStop[], s: RouteStripStretch | null | undefined, kind: StretchSpan['kind']): StretchSpan | null {
  if (!s) return null;
  const a = stops.findIndex(x => x.stopId === s.fromStopId);
  const b = stops.findIndex(x => x.stopId === s.toStopId);
  if (a < 0 || b < 0) return null;
  return { kind, label: kind === 'delaysStart' ? DELAY_STARTS_LABEL : BUNCHING_FORMS_LABEL, from: Math.min(a, b), to: Math.max(a, b) };
}

/** One sentence for screen readers: the direction, its ends, how many stops fall in each step, and the marked stretch. */
export function stripSummary(stops: readonly RouteStripStop[], mode: RouteStripMode, directionLabel: string, stretch: StretchSpan | null): string {
  if (stops.length === 0) return `${directionLabel}: no stops measured.`;
  const counts = new Map<Step, number>();
  let missing = 0;
  for (const s of stops) {
    const step = stopStep(s, mode);
    if (step == null) missing++; else counts.set(step, (counts.get(step) ?? 0) + 1);
  }
  const what = mode === 'delay' ? DELAY_LEGEND_TITLE : 'Share of gaps too short or too long';
  const steps = legendSteps(mode).filter(st => st !== 'early' || counts.has('early')).map(st => `${counts.get(st) ?? 0} ${stepLabel(mode, st).toLowerCase()}`).join(', ');
  const parts = [`${what}, ${directionLabel.toLowerCase()} from ${stops[0].name} to ${stops[stops.length - 1].name}, ${countOf(stops.length, 'stop')}: ${steps}${missing ? `, ${missing} ${NOT_MEASURED_VALUE}` : ''}.`];
  if (stretch) parts.push(`${stretch.label} between ${stops[stretch.from].name} and ${stops[stretch.to].name}.`);
  parts.push('Use the left and right arrow keys to hear each stop.');
  return parts.join(' ');
}

/** The typical delay as the strip treats it: where the timetable time is only approximate, running early reads as on time. */
export function shownDelayMin(stop: RouteStripStop): number | null {
  if (stop.delayMin == null) return null;
  return stop.delayMin < 0 && stop.timepoint === false ? 0 : stop.delayMin;
}

/** The gap figures as whole percents that add up: the total is rounded, then the too-long part is what remains of it. */
export function bunchParts(stop: RouteStripStop): { total: number; bunched: number; tooLong: number } | null {
  if (stop.bunchingShare == null || (stop.bunchingN ?? stop.n) <= 0) return null;
  return bunchTotalParts(stop.bunchingShare, stop.bunchedShare, stop.gappedShare);
}

/** The text for one stop on hover, focus or tap. */
export function stopDetail(stop: RouteStripStop): { name: string; lines: string[] } {
  const lines: string[] = [];
  if (stop.n > 0 && stop.delayMin != null) {
    const usual = Math.abs(stop.delayMin) < 0.05 || (stop.delayMin < 0 && stop.timepoint === false) ? USUALLY_ON_TIME : usuallyOffBy(tenth(Math.abs(stop.delayMin)), stop.delayMin > 0 ? 'late' : 'early');
    lines.push(stop.lateShare != null ? `${usual} · ${lateShareText(percentText(stop.lateShare))}` : usual);
  } else lines.push(DELAY_NOT_MEASURED);
  const parts = bunchParts(stop);
  if (parts && stop.bunchedShare != null && stop.gappedShare != null) lines.push(bunchedAndLong(`${parts.bunched}%`, `${parts.tooLong}%`));
  else if (parts) lines.push(`${parts.total}% of gaps too short or too long`);
  if (stop.uncertain) lines.push(LIVE_LESS_EXACT_HERE);
  return { name: stop.name, lines };
}

export interface RouteStripDirection {
  directionId: number;
  label: string;
  stops: RouteStripStop[];
  delaysStart: RouteStripStretch | null;
  bunchingForms: RouteStripStretch | null;
}

/**
 * One direction of a route from the Live analysis file, for one time of day. Stops are in route order. Stops off the
 * usual pattern (order below 0) are left out: in the 505's file they include a stop from the other end of the route.
 * Bunching figures are joined by stop id, and a stop with no gaps counted has no bunching value (not zero).
 */
export function routeStripFromV3(v3: LiveV3, directionId: number, band: DashboardBand = 'all', uncertain: readonly UncertainStart[] = []): RouteStripDirection {
  const bandData = v3.bands?.[band] ?? { stops: v3.stops, buildup: v3.buildup };
  const lessExact = uncertain.find(u => u.directionId === directionId)?.stops ?? 0;
  const bunchingBand = v3.bunching.find(b => b.directionId === directionId)?.bands[band] ?? null;
  const bunchingById = new Map((bunchingBand?.stops ?? []).map(s => [s.stopId, s]));
  const stops: RouteStripStop[] = bandData.stops
    .filter(s => s.directionId === directionId && s.order >= 0)
    .sort((a, b) => a.order - b.order)
    .map(s => {
      const b = bunchingById.get(s.stopId);
      return {
        stopId: s.stopId,
        name: tidyStopName(s.name),
        delayMin: s.n > 0 ? s.medianMin : null,
        lateShare: s.n > 0 ? s.lateShare : null,
        bunchingShare: b && b.n > 0 ? b.badShare : null,
        bunchedShare: b && b.n > 0 ? b.bunchedShare : null,
        gappedShare: b && b.n > 0 ? b.gappedShare : null,
        n: s.n,
        bunchingN: b?.n ?? 0,
        uncertain: s.order < lessExact,
        timepoint: s.timepoint,
      };
    });
  const buildup = bandData.buildup.find(b => b.directionId === directionId);
  const forms = buildup?.kind === 'forms' ? buildup.forms : null;
  const bForms = bunchingBand?.kind === 'forms' ? bunchingBand.forms : null;
  return {
    directionId,
    label: directionLabel(v3, directionId),
    stops,
    delaysStart: forms ? { fromStopId: forms.fromStopId, toStopId: forms.toStopId } : null,
    bunchingForms: bForms ? { fromStopId: bForms.fromStopId, toStopId: bForms.toStopId } : null,
  };
}

/**
 * What the strip key lists for a set of stops (one direction, or every direction a section draws): the less exact,
 * faded, not measured and early keys show only when a stop needs them. The straight strip, the branch strip and the
 * one key under a section of strips all read it here (CIV-1448).
 */
export function stripLegendFlags(stops: readonly RouteStripStop[], modes: readonly RouteStripMode[], minN: number): { anyUncertain: boolean; anyFaded: boolean; anyMissing: boolean; anyEarly: boolean } {
  return {
    anyUncertain: modes.length > 0 && stops.some(s => !!s.uncertain),
    anyFaded: stops.some(s => modes.some(m => isFadedStop(s, m, minN))),
    anyMissing: stops.some(s => modes.some(m => stopStep(s, m) == null)),
    anyEarly: modes.includes('delay') && stops.some(s => stopStep(s, 'delay') === 'early'),
  };
}
