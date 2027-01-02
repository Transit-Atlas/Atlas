/**
 * CIV-1715: the Studio "Schedules" page's data, one file per agency. Built from CIV-1684's comparison
 * (pipeline/feedCompare.ts) by `scripts/audit/compare-feed-dates.ts` in the cloud rebuild (scripts/studio/studio-builds.ts, CIV-1974),
 * uploaded to the private Live bucket under studio/files/ and read from there by the dev server (studioBeforeAfterDevUrl)
 * and the MCP; never in a public deployment. The input type is structural (a FeedComparison fits it) so nothing here pulls the pipeline into the app.
 */
import { PERIOD_KEYS, type PeriodKey } from './config';
import { frequencyChange } from './frequencyChange';
import { pairChanges, routePairKey } from './scheduleChangePairing';
import type { DayType } from './dayTypes';
import type { PeriodEdge } from './periodEdge';
import { compareRouteNumber } from './sortCompare';
import { countedOnDifferentDays, weekdaysNotCompared, type CountedOn } from './comparedWeekday';

/** One route on the compared day, on one side. Minutes after midnight for first/last (past 1440 runs into the night). */
export interface StudioRouteDay extends CountedOn {
  /** The map's route figure per period, in minutes; null or missing where the route has none. */
  headway: Partial<Record<PeriodKey, number | null>>;
  trips: number;
  first: number | null;
  last: number | null;
  /** Midday median run time per direction, whole minutes, lowest first. */
  runMinutes: number[];
  /** The fewest and most stops on the route's patterns, and its end stops' names (CIV-1827); missing in older files. */
  stops?: [number, number];
  ends?: [string, string];
  /** A period's late start or early end, as the route card reads it (CIV-1806); missing in older files. */
  edge?: Partial<Record<PeriodKey, PeriodEdge>>;
  /** CIV-3846: the route card's hour chart for the day, by hour (hours with a bar only); missing in older files. */
  byHour?: Record<string, number>;
  /** CIV-5240: per period, the longest scheduled wait between two trips, where longer than the figure; missing in older files. */
  longest?: Partial<Record<PeriodKey, number>>;
}

/**
 * How big a route's change is, which decides where the page puts it:
 * - `frequency`: a period's frequency starts, stops or moves to another grade (frequencyChange, CIV-1814 item 38), or the
 *   trip count moves by TRIP_STEP or more (and routes added or removed);
 * - `hours`: otherwise, the first or last trip moves by SPAN_STEP_MIN or more, or the trip time by RUN_STEP_MIN or more;
 * - `small`: everything else (a minute or two of span or trip time, a frequency a few minutes off, a trip or two).
 */
export type StudioChangeSize = 'frequency' | 'hours' | 'small';
export const TRIP_STEP = 3;
export const SPAN_STEP_MIN = 15;
export const RUN_STEP_MIN = 5;

export interface StudioRouteChange {
  route: string;
  name: string | null;
  /** Null: the route doesn't run on the compared day on that side (added or removed). */
  before: StudioRouteDay | null;
  after: StudioRouteDay | null;
  size: StudioChangeSize;
}

export interface StudioBeforeAfterFile {
  slug: string;
  before: { file: string; date: string };
  after: { file: string; date: string };
  /** The day type compared (Weekday for Kingston), or null when none could be. */
  day: DayType | null;
  /** Day types the comparison left out because a side's calendar doesn't hold that day's listed trips, and which side. */
  leftOut: Array<{ day: DayType; sides: Array<'before' | 'after'> }>;
  /** Changed, added and removed routes, in route order. */
  changes: StudioRouteChange[];
  unchanged: string[];
  /** CIV-6866: of the unchanged routes, those whose weekdays differ between the two weeks. For the MCP: the page shows nothing for them. Missing in older files. */
  otherWeekdays?: Array<Omit<StudioRouteChange, 'size'>>;
  /** CIV-7510: whether a saved file holds an earlier week of the newer side's season; missing in files built before the pair followed the map. */
  earlierSeason?: boolean;
  /**
   * Every route's drawn lines on the compared day, by side and route name (CIV-1731's map), changed or not. Missing in
   * files built before CIV-1731; a route that doesn't run on a side has no entry there.
   */
  lines?: { before: Record<string, StudioRouteLine[]>; after: Record<string, StudioRouteLine[]> };
}

/** One drawn line as [lng, lat] pairs (pipeline/feedCompare.ts's RouteLine). */
export type StudioRouteLine = Array<[number, number]>;

/** The four seasons, by month (Dec–Feb winter, Mar–May spring, Jun–Aug summer, Sep–Nov fall). */
export type StudioSeason = 'winter' | 'spring' | 'summer' | 'fall';
const SEASON_BY_MONTH: readonly StudioSeason[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'fall', 'fall', 'fall', 'winter'];

/** The season a schedule file is read in, from its YYYYMMDD date (CIV-2058), or null for a date it can't read. */
export function studioSeason(date: string): StudioSeason | null {
  const month = Number(/^\d{4}(\d{2})\d{2}$/.exec(date)?.[1]);
  return month >= 1 && month <= 12 ? SEASON_BY_MONTH[month - 1] : null;
}

/**
 * The two seasons the page names, or null (CIV-2058: when no earlier schedule from the same season exists). A file built before
 * CIV-7510 doesn't say: its pair was picked by hand because there was none.
 */
export function comparedSeasons(file: Pick<StudioBeforeAfterFile, 'before' | 'after' | 'earlierSeason'>): [StudioSeason, StudioSeason] | null {
  const before = studioSeason(file.before.date), after = studioSeason(file.after.date);
  return before && after && before !== after && !file.earlierSeason ? [before, after] : null;
}

/** Where the Vite dev server serves an agency's file (tmp/studio/<slug>-before-after.json). */
export const studioBeforeAfterDevUrl = (slug: string) => `/dev-studio/${slug}-before-after.json`;

// ---- Building the file from a comparison ----

interface InputDay extends CountedOn { headway: Partial<Record<PeriodKey, number | null>>; trips: number; first: number | null; last: number | null; runMinutes: Record<string, number>; edge?: Partial<Record<PeriodKey, PeriodEdge>>; stops?: [number, number]; ends?: [string, string]; byHour?: Record<string, number>; longest?: Partial<Record<PeriodKey, number>> }
interface InputRoute { route: string; longName: string | null; days: Partial<Record<DayType, InputDay>> }
/** The parts of pipeline/feedCompare.ts's FeedComparison this file reads. */
export interface StudioComparisonInput {
  slug: string;
  before: { file: string; date: string };
  after: { file: string; date: string };
  comparedDays: DayType[];
  /** Per day type left out, one reason per side, each starting "before:" or "after:". */
  notRead: Partial<Record<DayType, string[]>>;
  added: InputRoute[];
  removed: InputRoute[];
  changed: Array<{ route: string; longName: string | null; days: Partial<Record<DayType, { before: InputDay | null; after: InputDay | null }>> }>;
  unchanged: string[];
  otherWeekdays?: StudioComparisonInput['changed'];
}
/** The parts of pipeline/feedCompare.ts's FeedSide the lines come from. */
export interface StudioSideInput { routes: Record<string, { days: Partial<Record<DayType, { lines?: StudioRouteLine[] }>> }> }

const slim = (d: InputDay | null | undefined): StudioRouteDay | null => d ? {
  headway: Object.fromEntries(PERIOD_KEYS.filter(k => d.headway[k] != null).map(k => [k, d.headway[k]])),
  trips: d.trips,
  first: d.first,
  last: d.last,
  runMinutes: Object.values(d.runMinutes).map(Math.round).sort((a, b) => a - b),
  ...(d.edge && Object.keys(d.edge).length ? { edge: d.edge } : {}),
  ...(d.stops ? { stops: d.stops } : {}),
  ...(d.ends ? { ends: d.ends } : {}),
  ...(d.byHour && Object.keys(d.byHour).length ? { byHour: d.byHour } : {}),
  ...(d.longest && Object.keys(d.longest).length ? { longest: d.longest } : {}),
  ...(d.countedOn ? { countedOn: d.countedOn } : {}),
  ...(d.runsOn ? { runsOn: d.runsOn } : {}),
} : null;

const movedBy = (a: number | null | undefined, b: number | null | undefined, step: number) =>
  (a == null) !== (b == null) || (a != null && b != null && Math.abs(a - b) >= step);

/**
 * A route's frequency change across its periods (CIV-1814 item 38, Ryan "1", option a: the one shared rule,
 * shared/frequencyChange.ts): the biggest move in grades (steps; a start or stop outranks any), and whether any period
 * moved on the public scale. Null when no period changed grade. Moves inside the hidden 5 and 8 grades count, ranked
 * below public ones.
 */
export function routeFrequencyChange(before: StudioRouteDay | null, after: StudioRouteDay | null): { steps: number; publicChange: boolean } | null {
  const changes = PERIOD_KEYS.map(k => frequencyChange(before?.headway[k], after?.headway[k])).filter(c => c != null);
  if (!changes.length) return null;
  return { steps: Math.max(...changes.map(c => c.steps)), publicChange: changes.some(c => c.publicChange) };
}

/** Whether a period's frequency starts, stops or moves to another grade: these routes lead the page. */
export function frequencyMoved(before: StudioRouteDay | null, after: StudioRouteDay | null): boolean {
  return !!before && !!after && routeFrequencyChange(before, after) != null;
}

/**
 * How one time of day changed on a route, for the Studio map's colours (CIV-1731), by the same rule as the page's
 * groups (frequencyChange): `more` (service starts, or moves to a more frequent grade), `less` (it stops, or moves to a
 * less frequent grade), `same`, or `none` (no frequency on either side).
 */
export type StudioPeriodChange = 'more' | 'less' | 'same' | 'none';
export function periodChange(before: StudioRouteDay | null, after: StudioRouteDay | null, period: PeriodKey): StudioPeriodChange {
  const b = before?.headway[period] ?? null, a = after?.headway[period] ?? null;
  if (b == null && a == null) return 'none';
  const c = frequencyChange(b, a);
  return !c ? 'same' : c.better ? 'more' : 'less';
}

/** Where a route's change goes on the page (see StudioChangeSize). */
export function changeSize(before: StudioRouteDay | null, after: StudioRouteDay | null): StudioChangeSize {
  if (!before || !after) return 'frequency';
  if (frequencyMoved(before, after)) return 'frequency';
  if (Math.abs(before.trips - after.trips) >= TRIP_STEP) return 'frequency';
  if (movedBy(before.first, after.first, SPAN_STEP_MIN) || movedBy(before.last, after.last, SPAN_STEP_MIN)) return 'hours';
  const lo = (d: StudioRouteDay) => d.runMinutes[0], hi = (d: StudioRouteDay) => d.runMinutes[d.runMinutes.length - 1];
  if (movedBy(lo(before), lo(after), RUN_STEP_MIN) || movedBy(hi(before), hi(after), RUN_STEP_MIN)) return 'hours';
  return 'small';
}

const byRoute = (a: { route: string }, b: { route: string }) => compareRouteNumber(a.route, b.route);

const sideLines = (side: StudioSideInput, day: DayType): Record<string, StudioRouteLine[]> => Object.fromEntries(
  Object.entries(side.routes)
    .map(([name, r]) => [name, r.days[day]?.lines ?? []] as const)
    .filter(([, lines]) => lines.length > 0)
    .sort((a, b) => byRoute({ route: a[0] }, { route: b[0] })));

/** The page's file. With both sides, it also carries every route's lines on the compared day. */
export function studioBeforeAfterFile(cmp: StudioComparisonInput, sides?: { before: StudioSideInput; after: StudioSideInput }): StudioBeforeAfterFile {
  const day = cmp.comparedDays.includes('Weekday') ? 'Weekday' : (cmp.comparedDays[0] ?? null);
  const changes: StudioRouteChange[] = [];
  if (day) {
    for (const r of cmp.added) if (r.days[day]) changes.push({ route: r.route, name: r.longName, before: null, after: slim(r.days[day]), size: 'frequency' });
    for (const r of cmp.removed) if (r.days[day]) changes.push({ route: r.route, name: r.longName, before: slim(r.days[day]), after: null, size: 'frequency' });
    for (const c of cmp.changed) {
      const entry = c.days[day];
      if (!entry) continue;
      const before = slim(entry.before), after = slim(entry.after);
      changes.push({ route: c.route, name: c.longName, before, after, size: changeSize(before, after) });
    }
  }
  // A route renamed only in case, spacing or punctuation is one changed route, not one removed and one added (CIV-1864, #1631).
  const paired = pairChanges<StudioRouteDay, StudioRouteChange>(changes).map(c => (c.before && c.after ? { ...c, size: changeSize(c.before, c.after) } : c));
  paired.sort(byRoute);
  // A route renamed between two weeks with no weekday in common: one route, and not compared (CIV-6866).
  const apart = paired.filter(c => countedOnDifferentDays(c.before, c.after));
  const otherWeekdays = [...apart.map(({ route, name, before, after }) => ({ route, name, before, after })), ...(day === 'Weekday' ? (cmp.otherWeekdays ?? []).map(c => ({ route: c.route, name: c.longName, before: slim(c.days.Weekday?.before), after: slim(c.days.Weekday?.after) })) : [])];
  const leftOut = (Object.entries(cmp.notRead) as Array<[DayType, string[]]>).map(([d, why]) => ({
    day: d,
    sides: (['before', 'after'] as const).filter(side => why.some(w => w.startsWith(`${side}:`))),
  }));
  return {
    slug: cmp.slug,
    before: { file: cmp.before.file, date: cmp.before.date },
    after: { file: cmp.after.file, date: cmp.after.date },
    day,
    leftOut,
    changes: paired.filter(c => !apart.includes(c)),
    unchanged: [...cmp.unchanged, ...apart.map(c => c.route)],
    ...(otherWeekdays.length ? { otherWeekdays } : {}),
    ...(sides && day ? { lines: { before: sideLines(sides.before, day), after: sideLines(sides.after, day) } } : {}),
  };
}

/**
 * Studio's page reads the file through this (CIV-1868): a route written differently in the two schedules ("KING", "King")
 * is one changed route, not one removed and one added, the same pairing the MCP's schedule_changes uses
 * (shared/scheduleChangePairing.ts). The paired route's older lines move under its newer name so the map still draws both.
 * CIV-6866: a part-week route in one of the two weeks alone was neither added nor removed, so the page leaves it out, lines included.
 */
export function pairedStudioFile(file: StudioBeforeAfterFile): StudioBeforeAfterFile {
  const addedByKey = new Map(file.changes.filter(c => !c.before && c.after).map(c => [routePairKey(c.route), c.route] as const));
  const renamed = file.changes.filter(c => c.before && !c.after).map(c => [c.route, addedByKey.get(routePairKey(c.route))] as const).filter((p): p is readonly [string, string] => !!p[1] && p[1] !== p[0]);
  const all = pairChanges(file.changes).map(c => (c.before && c.after ? { ...c, size: changeSize(c.before, c.after) } : c)).sort(byRoute);
  const changes = all.filter(c => !weekdaysNotCompared(c)), gone = all.filter(c => weekdaysNotCompared(c)).map(c => c.route);
  // A route not compared (no weekday in common) isn't counted, or said, as one that didn't change.
  const apart = new Set((file.otherWeekdays ?? []).filter(weekdaysNotCompared).map(c => c.route)), unchanged = apart.size ? file.unchanged.filter(r => !apart.has(r)) : file.unchanged;
  if (!file.lines || !(renamed.length || gone.length)) return { ...file, changes, unchanged };
  const before = { ...file.lines.before }, after = { ...file.lines.after };
  for (const route of gone) { delete before[route]; delete after[route]; }
  for (const [oldName, newName] of renamed) if (before[oldName]) { before[newName] = before[oldName]; delete before[oldName]; }
  return { ...file, changes, unchanged, lines: { before, after } };
}
