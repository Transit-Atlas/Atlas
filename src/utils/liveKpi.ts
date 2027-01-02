/**
 * The five headline figures of the Live dashboard with their change from last week.
 * A change is coloured only when it is bigger than normal noise: the rule (weekChangeTone, dailyNoise, NOISE_RULE) lives
 * in shared/liveDashboard so the dashboard and Full analysis colour changes the same way.
 */
import { runTimeDiffMin, dailyNoise, healthyCounts, weekChangeTone, type CompareKey, type DailyValues, type DayKind, type LiveV3, type WeekMetrics } from '../../shared/liveDashboard';
import { dateRange } from '../../shared/dateText';
import { MISSING_VALUE } from '../../shared/missingValue';
import { LIVE_CARD_TEXT, BUNCHING_LABEL, DELIVERED_SHARE_WORDS, EXTRA_WAIT_LABEL, LATE_LABEL, lateTileCaption, SERVICE_DELIVERED_TITLE, TRIP_TIME_LABEL, bunchPartsText, excludingWeeksText, leftOutReason, runTimeDiffText } from '../../shared/liveWording';
import type { OnTimeWords } from '../../shared/liveWording';
import { minutesText, tenth as clean } from '../../shared/liveFormat';
import { runTimeAmount } from '../../shared/headwayText';
import { percentTenthText, percentText } from '../../shared/numberText';
import { plural } from '../../shared/overflowText';

export type KpiTone = 'better' | 'worse' | 'same';

export interface Kpi {
  key: CompareKey | 'typicalGap';
  label: string;
  value: string;
  sub: string;
  /** Sample size behind this week's figure (0 when there is none). */
  n: number;
  /** What `n` counts, for the hover text. */
  unit: string;
  nLastWeek: number | null;
  delta: { arrow: 'up' | 'down' | 'none'; text: string; tone: KpiTone; spoken: string } | null;
  lastWeekText: string | null;
  /** A second caption line saying what the figure covers (the route tiles' Run time: "both directions"). */
  scope?: string;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
/** The Bunching tile shows its two parts when the file has them (CIV-302): "7% · 21%" over "too close · too far apart". */
const bunchSplitOf = (b: { bunched?: number; gapped?: number }) => b.bunched != null && b.gapped != null;
const BUNCHING_SPLIT_CAPTION = 'too close · too far apart';
export const bunchingIsSplit = (k: Pick<Kpi, 'key' | 'sub'>): boolean => k.key === 'bunching' && k.sub === BUNCHING_SPLIT_CAPTION;

/** The first number a tile writes ("30 min" → 30, "99.9%" → 99.9, "7% · 21%" → 7), or null. */
const leadingNumber = (text: string | null): number | null => {
  const m = text?.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

/**
 * The change line: "last week 10%" (label first, then last week's value as the tile writes it, `lastText`) or "same as
 * last week". The direction is the separate `arrow`, drawn as a small mark coloured by `tone`. Without `lastText` the
 * line gives the size of the change ("1 pt"). `isShare` figures are 0-1 and change in points; the rest in minutes.
 */
export function kpiDelta(key: CompareKey, now: number | null, before: number | null, lowerIsBetter: boolean, isShare: boolean, noise: number | null = null, lastText: string | null = null, nowText: string | null = null, sameAs: [string | null, string | null] | null = null): Kpi['delta'] {
  if (now == null || before == null) return null;
  const diff = isShare ? (now - before) * 100 : now - before;
  const mag = round1(Math.abs(diff));
  const unit = isShare ? 'pt' : 'min';
  // Equal as displayed (same rounding as the tile) reads as no change, never an arrow next to an equal number.
  if (mag === 0 || (lastText != null && nowText === lastText) || (sameAs != null && sameAs[0] != null && sameAs[0] === sameAs[1])) return { arrow: 'none', text: lastText ? 'same as last week' : 'same', tone: 'same', spoken: 'same as last week' };
  const up = diff > 0;
  const { tone, big, measured } = weekChangeTone(key, now, before, lowerIsBetter, noise);
  // #1487: the spoken size is the change between the two numbers as the tile writes them ("30 min", last week "32 min": 2 min),
  // never the unrounded one ("1.2 min") that a listener cannot square with what the card shows.
  const shownNow = leadingNumber(nowText), shownLast = leadingNumber(lastText);
  const said = shownNow != null && shownLast != null ? round1(Math.abs(shownNow - shownLast)) : mag;
  const word = isShare ? plural(said, 'point') : 'min';
  return {
    arrow: up ? 'up' : 'down',
    text: lastText ? `last week ${lastText}` : `${clean(mag)} ${unit}`,
    tone,
    spoken: `${lastText ? `last week ${lastText}, ${up ? 'up' : 'down'} ${clean(said)} ${word}` : `${up ? 'up' : 'down'} ${clean(mag)} ${word} from last week`}${big ? (measured ? ', a bigger change than usual day to day' : '') : (measured ? ', within the usual day-to-day change' : ', a small change')}`,
  };
}

/** "2 min faster than the schedule", from the same whole minutes the tile and the Run time section show. */
function runTimeCaption(typicalMin: number, scheduledMin: number): string {
  return runTimeDiffText(runTimeDiffMin(typicalMin, scheduledMin));
}

/** The tiles that have a figure this week (a measure with nothing behind it is left out, not shown as a dash). `runTimeScope` is the Run time tile's second caption line. */
/** oneBunchingFigure: Bunching as its one total share, never its two parts (CIV-2021, Studio: "0% · 0%" read as two unlabelled numbers). */
export function kpiTiles(w: NonNullable<LiveV3['weekly']>, daily: DailyValues = {}, runTimeScope?: string, { oneBunchingFigure = false, typicalGap = false, window }: { oneBunchingFigure?: boolean; /** CIV-5473: the recorded gap between vehicles as its own row, after Bunching (the Live route card). */ typicalGap?: boolean; /** CIV-2222: the page's on-time window (v3.thresholds), for the Late caption. */ window?: OnTimeWords | null } = {}): Kpi[] {
  const bunchSplit = (b: { bunched?: number; gapped?: number }) => !oneBunchingFigure && bunchSplitOf(b);
  const t = w.thisWeek, l = w.lastWeek;
  const nThis = t.healthyDates.length, nLast = l.healthyDates.length;
  const mk = (key: Kpi['key'], label: string, value: string, sub: string, n: number, unit: string, nLast: number | null, delta: Kpi['delta'], last: string | null): Kpi => ({ key, label, value, sub, n, unit, nLastWeek: nLast, delta, lastWeekText: last });
  const compare = w.comparable;
  /** The one noise for every tile: that measure's own day-to-day spread (null leaves the fixed stand-in). */
  const noise = (key: CompareKey) => dailyNoise(daily[key] ?? [], nThis, nLast);
  const bunchText = (b: WeekMetrics['bunching']) => (b ? (bunchSplit(b) ? bunchPartsText(b.share, b.bunched!, b.gapped!) : percentText(b.share)) : null);
  // Last week's two parts are shown only when this week's are too (and last week has them): the same form on both lines.
  const lastBunch = l.bunching ? (t.bunching && bunchSplit(t.bunching) && bunchSplit(l.bunching) ? bunchText(l.bunching) : percentText(l.bunching.share)) : null;
  const lateT = t.late ? percentText(t.late.share) : null, tripT = t.tripTime ? runTimeAmount(t.tripTime.typicalMin) : null, waitT = t.extraWait ? minutesText(t.extraWait.minutes) : null, delT = t.delivered?.share != null ? percentTenthText(t.delivered.share) : null;
  const tiles = [
    mk('late', LATE_LABEL, t.late ? percentText(t.late.share) : MISSING_VALUE, lateTileCaption(window), t.late?.n ?? 0, 'departures', l.late?.n ?? null,
      compare ? kpiDelta('late', t.late?.share ?? null, l.late?.share ?? null, true, true, noise('late'), l.late ? percentText(l.late.share) : null, lateT) : null, l.late ? percentText(l.late.share) : null),
    mk('tripTime', TRIP_TIME_LABEL, t.tripTime ? runTimeAmount(t.tripTime.typicalMin) : MISSING_VALUE, t.tripTime ? runTimeCaption(t.tripTime.typicalMin, t.tripTime.scheduledMin) : 'too few trips measured', t.tripTime?.n ?? 0, 'trips', l.tripTime?.n ?? null,
      compare ? kpiDelta('tripTime', t.tripTime?.typicalMin ?? null, l.tripTime?.typicalMin ?? null, true, false, noise('tripTime'), l.tripTime ? runTimeAmount(l.tripTime.typicalMin) : null, tripT) : null, l.tripTime ? runTimeAmount(l.tripTime.typicalMin) : null),
    mk('extraWait', EXTRA_WAIT_LABEL, t.extraWait ? minutesText(t.extraWait.minutes) : MISSING_VALUE, 'longer wait than scheduled', t.extraWait?.gaps ?? 0, 'gaps', l.extraWait?.gaps ?? null,
      compare ? kpiDelta('extraWait', t.extraWait?.minutes ?? null, l.extraWait?.minutes ?? null, true, false, noise('extraWait'), l.extraWait ? minutesText(l.extraWait.minutes) : null, waitT) : null, l.extraWait ? minutesText(l.extraWait.minutes) : null),
    mk('bunching', BUNCHING_LABEL, bunchText(t.bunching) ?? MISSING_VALUE, t.bunching && bunchSplit(t.bunching) ? BUNCHING_SPLIT_CAPTION : 'of gaps between vehicles bunched or too long', t.bunching?.gaps ?? 0, 'gaps', l.bunching?.gaps ?? null,
      compare ? kpiDelta('bunching', t.bunching?.share ?? null, l.bunching?.share ?? null, true, true, noise('bunching'), lastBunch, bunchText(t.bunching), [t.bunching ? percentText(t.bunching.share) : null, l.bunching ? percentText(l.bunching.share) : null]) : null, lastBunch),
    mk('delivered', SERVICE_DELIVERED_TITLE, t.delivered?.share != null ? percentTenthText(t.delivered.share) : MISSING_VALUE, DELIVERED_SHARE_WORDS, t.delivered ? t.delivered.seen + t.delivered.notSeen : 0, 'trips', l.delivered ? l.delivered.seen + l.delivered.notSeen : null,
      compare ? kpiDelta('delivered', t.delivered?.share ?? null, l.delivered?.share ?? null, false, true, noise('delivered'), l.delivered?.share != null ? percentTenthText(l.delivered.share) : null, delT) : null, l.delivered?.share != null ? percentTenthText(l.delivered.share) : null),
  ];
  // CIV-5473 (from Week by week): neither way is better by itself, so it never takes a colour or an arrow; its timetable gap is not shown.
  const gapT = t.bunching?.typicalGapMin, gapL = l.bunching?.typicalGapMin;
  if (typicalGap && gapT != null) {
    const last = gapL != null ? minutesText(gapL) : null;
    tiles.splice(tiles.findIndex(k => k.key === 'bunching') + 1, 0, mk('typicalGap', LIVE_CARD_TEXT.typicalGap, minutesText(gapT), 'the middle gap between vehicles', t.bunching?.gaps ?? 0, 'gaps', l.bunching?.gaps ?? null,
      compare && last ? { arrow: 'none', text: `last week ${last}`, tone: 'same', spoken: `last week ${last}` } : null, last));
  }
  return tiles.filter(k => k.value !== MISSING_VALUE).map(k => (k.key === 'tripTime' && runTimeScope ? { ...k, scope: runTimeScope } : k));
}

/**
 * The line under the tiles, only when the two weeks cannot be compared (the subtitle names both weeks otherwise):
 * "Oct 8–14: too few days of good recordings to compare with Oct 1–7".
 */
export function weekNotComparableLine(w: NonNullable<LiveV3['weekly']>): string | null {
  const range = (wk: WeekMetrics) => (wk.dates.length ? dateRange(wk.dates[0], wk.dates[wk.dates.length - 1]) : 'no days');
  return w.comparable ? null : `${range(w.thisWeek)}: too few days of good recordings to compare with ${range(w.lastWeek)}`;
}

/** The days a week left out (recorded too incompletely to count). */
export const leftOutDates = (wk: WeekMetrics): string[] => wk.dates.filter(d => !wk.healthyDates.includes(d));

/**
 * #1924: the dates behind "Data up to", without the trailing days the week left out, so the pill never names a day the
 * table says it excluded (TTC on Nov 27: "Data up to Nov 27" over "Excluding Nov 27", today's half-recorded day). The same
 * array back when nothing is trimmed.
 */
export function datesUpToLastCounted(dates: readonly string[], wk: WeekMetrics | null | undefined): readonly string[] {
  if (!wk) return dates;
  const left = new Set(leftOutDates(wk));
  let end = dates.length;
  while (end > 0 && left.has(dates[end - 1])) end--;
  return end === dates.length ? dates : dates.slice(0, end);
}

/** The days two weeks leave out, as the week table's "Excluding …" line (empty when none) and that line's hover text. */
export function excludingDays(w: { thisWeek: WeekMetrics; lastWeek: WeekMetrics; leftOutEverywhere?: { thisWeek: string[]; lastWeek: string[] }; notMatched?: string[] } | null | undefined): { text: string | null; title: string | null } {
  // The network names only the days every route left out (CIV-910 Q2); a route names its own.
  const thisLeft = w ? w.leftOutEverywhere?.thisWeek ?? leftOutDates(w.thisWeek) : [], lastLeft = w ? w.leftOutEverywhere?.lastWeek ?? leftOutDates(w.lastWeek) : [];
  return { text: excludingWeeksText(thisLeft, lastLeft), title: leftOutReason([...lastLeft, ...thisLeft], w?.notMatched) };
}

/**
 * The same line in two parts, so the days left out can stand on a line of their own: "This week is Oct 8–14 and last week is
 * Oct 1–7." and "Excluding Oct 11 this week, Oct 5 last week." (only the week that left days out is named; null when every day
 * of both weeks counted).
 */
export function weekWindowParts(w: NonNullable<LiveV3['weekly']> & { leftOutEverywhere?: { thisWeek: string[]; lastWeek: string[] } }): { weeks: string; days: string | null; reason: string | null } {
  const range = (wk: WeekMetrics) => (wk.dates.length ? dateRange(wk.dates[0], wk.dates[wk.dates.length - 1]) : 'no days');
  const weeks = `This week is ${range(w.thisWeek)} and last week is ${range(w.lastWeek)}.`;
  // The network names only the days every route left out (CIV-910 Q2); a route names its own.
  const thisLeft = w.leftOutEverywhere?.thisWeek ?? leftOutDates(w.thisWeek), lastLeft = w.leftOutEverywhere?.lastWeek ?? leftOutDates(w.lastWeek);
  const text = excludingWeeksText(thisLeft, lastLeft);
  const days = text ? `${text}.` : null;
  return {
    weeks: w.comparable ? weeks : `Not enough days of good recordings to compare two weeks: each needs at least ${w.minHealthyDays}. ${weeks}`,
    days,
    reason: leftOutReason([...thisLeft, ...lastLeft], w.notMatched),
  };
}

export type { DayKind };

/**
 * Late share for one kind of day, from the per-date counts over this week's days with good recordings, so the
 * "All days" figure is the same number as the Late tile.
 */
export function lateForDays(byDate: ReadonlyArray<{ date: string; n: number; late: number }>, healthyDates: readonly string[], kind: DayKind): { share: number; n: number; days: number } | null {
  const c = healthyCounts(byDate, healthyDates, kind);
  return c ? { share: c.lateShare, n: c.n, days: c.days } : null;
}
