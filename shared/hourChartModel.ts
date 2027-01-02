import { branchBase, namesBranches } from './branchCode';
import { rowBranchCode, withBranchCode } from './routeCardRowHelpers';
import { feedPlaceName } from './nameCase';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { isHourInPeriod, periodKeyForHour, type PeriodKey } from './config';
import { branchStackColor } from './colors';
import { branchDisplayHourHeadway } from './routeFacts';
import { mainStretchHour, medianHeadway, sharedReadingInHour, shouldShowTrunkSummary, sparklineSourceDirections, trunkSparklineByHour, worstDirectionByHour } from './routeCardTrunk';
import { HOUR_TO_PERIOD } from './sparklinePeriods';
import { mainStretchTripsInHour } from './measuringStop';
import { isOnDemandRoute } from './onDemandRoute';
import type { PeriodEdge } from './periodEdge';
import { readCardAtMapStop } from './routeCardMapStop';
import { directionStretch, type MainStretch } from './measuringStop';
import { withMainStretch } from './measuringStop';
import { minutesPerTrip } from './hourWait';

/**
 * The hour chart's model (CIV-1011 #10): each direction's hour values, its scale, each bar's height, colour and
 * emphasis, and which period band is lit. The route card's chart and every chart of its full-day view read these, so
 * the same hour draws the same way everywhere, and no chart fills its hours by a rule of its own (CIV-1118).
 */

type HourSeries = Partial<Record<number, number | null | undefined>>;

/** The scale's top in trips per minute: the busiest hour of any series given, never below `floor`. */
export function hourChartMaxFreq(series: readonly HourSeries[], hours: readonly number[], floor = 0): number {
  let max = floor;
  for (const byHour of series) {
    for (const h of hours) {
      const v = byHour[h];
      if (v != null && v > 0 && 1 / v > max) max = 1 / v;
    }
  }
  return max;
}

/**
 * Bar height for one hour. Height is proportional to trips per hour (1 / headway) measured from zero,
 * so a 35-minute hour is ~2/3 the height of a 23-minute hour instead of collapsing to a stub. A small
 * floor keeps any hour with service visible.
 */
/** The smallest bar an hour chart draws (CIV-4882: also an hour's bar when it has trips but no gap figure). */
export const sparklineFloorHeight = (chartHeight: number): number => Math.min(3, chartHeight);

export function sparklineBarHeight(headway: number | null | undefined, maxFreq: number, chartHeight: number): number {
  if (headway == null || !(headway > 0) || !(maxFreq > 0)) return 0;
  const floor = sparklineFloorHeight(chartHeight);
  return Math.max(floor, Math.round((1 / headway) / maxFreq * chartHeight));
}

export interface AxisTick { label: string; /** 0-1 of the chart height, measured up from zero. */ fraction: number }

/**
 * Axis for the full-day frequency charts, in trips per hour (CIV-1311, Ryan picked 2026-11-03): bars are as tall as
 * 1/headway on the chart's fixed scale (sparklineBarHeight), so trips per hour is linear in bar height. Ticks are
 * round, evenly spaced multiples of one step, rising from zero: the axis no longer reads minutes that shrink going up.
 */
export function tripsPerHourAxisTicks(maxFreq: number, height: number): AxisTick[] {
  if (!(maxFreq > 0)) return [];
  const minGap = height < 60 ? 16 : 24;
  const maxTicks = height < 60 ? 2 : 3;
  const maxPerHour = maxFreq * 60;
  for (const step of [1, 2, 3, 4, 5, 10, 15, 20, 25, 50, 100]) {
    const count = Math.floor(maxPerHour / step + 1e-9);
    if (count < 1) return [];
    if (count > maxTicks || (step / maxPerHour) * height < minGap) continue;
    // CIV-1343: the axis starts at 0, on the chart's bottom edge.
    return Array.from({ length: count + 1 }, (_, i) => {
      const value = step * i;
      return { label: String(value), fraction: Math.min(1, value / maxPerHour) };
    }).reverse();
  }
  return [];
}

/** How strongly a bar draws: full in the selected period (or with none selected), then the lit band, else faded. */
export function hourBarEmphasis(hour: number, activePeriod: string | null, litPeriod: string | null): 'active' | 'lit' | 'dim' {
  if (!activePeriod || isHourInPeriod(hour, activePeriod)) return 'active';
  return litPeriod && HOUR_TO_PERIOD[hour] === litPeriod ? 'lit' : 'dim';
}

/**
 * The period whose band is lit: the hovered one, else the selected period when it has bars. A period with
 * no bars gets no band: over empty columns it reads as a placeholder (a night route at midday). CIV-933.
 */
export function hourChartLitPeriod(hoverPeriod: string | null, activePeriod: string | null, byHour: HourSeries, hours: readonly number[]): string | null {
  if (hoverPeriod) return hoverPeriod;
  return activePeriod && hours.some(h => isHourInPeriod(h, activePeriod) && byHour[h] != null) ? activePeriod : null;
}

/**
 * The hour chart's bars: each hour's own figure (CIV-5406). Ryan's hour rule (CIV-4252, CIV-4878: "An hour's figure is the middle
 * gap between that hour's departures, or its average gap if that is longer") applies to every hour figure, so an hour busier than
 * its period reads its own figure (TTC 505 westbound, weekday 7-9 AM: every 5 under an AM peak graded every 10). This replaces
 * #91's floor, which drew any hour under three quarters of its period's value at the period's value.
 */
export function sparklineHeadwayByHour(
  directions: ShapeProperties[],
  hours: readonly number[],
): Record<number, number | null> {
  // The median across branches avoids min-spike artifacts (#98). Each branch's hour as its hover row reads it (branchDisplayHourHeadway): the paired-trip floor (#761) stays, so two
  // trips a minute or two apart never read as every 2.
  return Object.fromEntries(hours.map(h => {
    const values = directions.map(d => branchDisplayHourHeadway(d, h)).filter((v): v is number => v != null);
    return [h, values.length === 0 ? null : values.length === 1 ? values[0] : medianHeadway(values)];
  })) as Record<number, number | null>;
}

/** A direction's "Shared stretch" value in a period, as the route card's row reads it (directionReading's headline, routeCardRows); null where the card has none. */
export interface SharedStretchReading {
  /** The line's number (a part-period line's full-window wait). */
  headway: number;
  /** The late start or early end the card words with it ("every 30 min until 12:11 AM"). */
  edge?: PeriodEdge;
  /** CIV-5418: a line held to a route whose own words aren't an edge ("every 23 min, with one 55 min gap") carries them whole. */
  words?: string;
}
export type SharedStretchIn = (dirId: number, period: PeriodKey) => SharedStretchReading | null;

/** The direction groups the hour chart reads: the card's rows (realTier) and its limited patterns (span). */
export interface HourChartGroup {
  realTier: ShapeProperties[];
  span: ShapeProperties[];
  /** The direction's stretch features when none of them has a row in the period (the card reads its line from them). */
  idleStretchFeatures?: ShapeProperties[];
  /** The direction's every feature, and whether its bars read the main stretch where more buses pass it than the card's one row has (CIV-7057). */
  directionFeatures?: ShapeProperties[];
  wholeStretchBars?: true;
}

/**
 * One direction's hourly series, as every hour chart shows it. A direction whose branches share a trunk uses the
 * combined trunk curve; otherwise its branches are merged.
 */
export function directionHourSeries(
  group: HourChartGroup & { dirId?: number },
  period: TimePeriod,
  hours: readonly number[],
  sharedIn?: SharedStretchIn,
): Record<number, number | null> {
  // CIV-3802: rows an agency named (stretchNamedRow, endSectionRows) split one card row into the sections' rows. That is a card
  // change only: the direction's bars stay as they were before the split (#2175, CIV-3777: they were dropped, so Pace 221's
  // northbound-only hours lost their bars). Before the split the direction's one row was the pattern that runs farthest.
  const named = group.realTier.some(d => d.stretchNamedRow === true);
  if (named) group = { ...group, realTier: unsplitRows(group.realTier) };
  const sharedFor = !named && sharedIn && group.dirId != null ? (p: PeriodKey) => sharedIn(group.dirId!, p) : undefined;
  const unshared = rowsHourSeries(group, period, hours, sharedFor);
  // CIV-5247 (#1683): a named direction whose card shows a Shared stretch line (RIPTA 20 southbound: two named end sections,
  // the card "every 15" on the shared stretch) drew its farthest section's own bars (every 30). Each hour with a bar reads
  // the card's Shared stretch line for that hour's period, as an unnamed direction does (#2131); a named direction with no
  // Shared stretch line keeps its bars (CIV-3802).
  const namedShared = named && sharedIn && group.dirId != null ? (p: PeriodKey) => sharedIn(group.dirId!, p) : undefined;
  const series = namedShared
    ? Object.fromEntries(hours.map(h => {
      const pk = periodKeyForHour(h);
      const shared = pk && unshared[h] != null ? namedShared(pk) : null;
      return [h, shared ? hourOnSharedStretch(group.realTier, shared, h) : unshared[h]];
    })) as Record<number, number | null>
    : unshared;
  const idle = group.realTier.length === 0 ? group.idleStretchFeatures : undefined;
  if (!sharedFor || !idle) return series;
  // CIV-3923 (#2142): a direction with no row in the period, whose card line is read from its stretch features (TTC 131
  // Northbound on PM peak: "Shared stretch every 13"), drew no bars at all. Each hour its main stretch runs reads the card's
  // line for the hour's period.
  return Object.fromEntries(hours.map(h => {
    const pk = periodKeyForHour(h);
    const shared = pk && mainStretchTripsInHour(idle, h) > 0 ? sharedFor(pk) : null;
    return [h, shared ? hourOnSharedStretch(idle, shared, h) : null];
  })) as Record<number, number | null>;
}

/**
 * A named direction's rows as the card had them before the split: the rows nobody named, plus the one row the direction showed,
 * the pattern that runs farthest (the named end section with the highest index; the sections are listed shortest first), back on
 * the main stretch and unnamed.
 */
function unsplitRows(rows: readonly ShapeProperties[]): ShapeProperties[] {
  const named = rows.filter(d => d.stretchNamedRow === true);
  const farthest = named.reduce((best, d) => ((d.stretchRole === 'tail' ? (d.stretchIndex ?? 0) + 1 : 0) > (best.stretchRole === 'tail' ? (best.stretchIndex ?? 0) + 1 : 0) ? d : best));
  return [...rows.filter(d => d.stretchNamedRow !== true), beforeSplit(farthest, namedMainStretch(named))];
}

/** The main stretch as the named rows carry it: the row that stands for the main stretch has its card reading (rows). */
function namedMainStretch(named: readonly ShapeProperties[]) {
  return named.map(d => (d.stretchRole === 'main' ? directionStretch(d) : null)).find(m => m?.rows) ?? undefined;
}

/**
 * A named row as it was before the split: on the main stretch, unnamed, and read at the main stretch's stop as the card read it
 * then (readCardAtMapStop). The card had read the row at its own section's stop, so Pace 221's Wolf Rd row carried only its own
 * 13 trips, not the 24 on the main stretch (#2175). Other rows are returned as they are.
 */
function beforeSplit(d: ShapeProperties, main: MainStretch | undefined): ShapeProperties {
  if (d.stretchNamedRow !== true) return d;
  const { stretchNamedRow: _named, ...rest } = d;
  return readCardAtMapStop(withMainStretch({ ...rest, stretchRole: 'main', stretchIndex: 0, stretchCovers: ['main'] } as ShapeProperties, main));
}

/** A route's directions with each named row as it was before the split (beforeSplit), per direction. */
function directionsBeforeSplit(directions: readonly ShapeProperties[]): ShapeProperties[] {
  if (!directions.some(d => d.stretchNamedRow === true)) return [...directions];
  return directions.map(d => beforeSplit(d, namedMainStretch(directions.filter(o => o.stretchNamedRow === true && o.directionId === d.directionId))));
}

/**
 * How many trips a direction's hour counts, for an hour with no gap figure (CIV-4882). On a shared stretch they are counted where
 * the hour's figure is read (CIV-5314), as Atlas Studio counts them: a row's own count is at another stop, so TTC 79's 1 AM said
 * "2 trips" where one passes the shared part, and nine hours with one bus there drew no bar at all.
 */
export function directionHourTrips(dirId: number | null | undefined, rows: readonly ShapeProperties[], h: number, sharedIn?: SharedStretchIn): number {
  const pk = periodKeyForHour(h);
  // CIV-8259: an on-demand direction has no shared line to ask for, so its bars keep to the shared stretch, where its waits were read.
  const onShared = (pk && dirId != null && sharedIn?.(dirId, pk)) || rows.some(isOnDemandRoute) ? mainStretchTripsInHour(rows, h) : 0;
  return onShared > 0 ? onShared : Math.max(0, ...rows.map(row => Number((row.departuresByHour as Record<string, number> | undefined)?.[h] ?? 0)));
}

/** An hour on a direction's shared stretch: its own figure there (CIV-5314), else the card's line for the hour's period. */
function hourOnSharedStretch(rows: readonly ShapeProperties[], shared: SharedStretchReading, h: number): number | null {
  const own = mainStretchHour(rows, h);
  return own !== undefined ? own : sharedReadingInHour(shared, h);
}

/** One row's bars, with the main stretch's own figure in each hour where the row has none or more buses pass it than the row has. */
function withStretchHours(bars: Record<number, number | null>, row: ShapeProperties, direction: readonly ShapeProperties[], hours: readonly number[]): Record<number, number | null> {
  return Object.fromEntries(hours.map(h => {
    const own = Number((row.departuresByHour as Record<string, number> | undefined)?.[h] ?? 0);
    return [h, bars[h] == null || mainStretchTripsInHour(direction, h) > own ? mainStretchHour(direction, h) ?? bars[h] : bars[h]];
  })) as Record<number, number | null>;
}

/** directionHourSeries from the card's rows alone. */
function rowsHourSeries(
  group: HourChartGroup,
  period: TimePeriod,
  hours: readonly number[],
  sharedFor: ((p: PeriodKey) => SharedStretchReading | null) | undefined,
): Record<number, number | null> {
  if (group.realTier.length >= 2 && shouldShowTrunkSummary(group.realTier, period)) return trunkSparklineByHour(group.realTier, hours, sharedFor);
  const merged = sparklineHeadwayByHour(group.realTier, hours);
  // CIV-5314 (Atlas-Internal#1661): a direction whose one row is a tail that covers the main stretch reads the main stretch where
  // the card shows its Shared stretch line, as two rows do: DRT 900 Saturday eastbound read the Centennial Circle trips alone at
  // Rosebank (every 30-33) beside the card's "Shared stretch every 15" at Jeffery, where Pickering Parkway's trips join.
  // CIV-7057: TTC 320 northbound, Sunday 5 AM: the Steeles buses alone read every 15 where Wilson's, between them, make it every 8.
  if (group.wholeStretchBars && group.realTier.length === 1) return withStretchHours(merged, group.realTier[0], group.directionFeatures ?? group.realTier, hours);
  const loneCoversMain = group.realTier.length === 1 && group.realTier[0].stretchRole === 'tail' && (group.realTier[0].stretchCovers ?? []).includes('main');
  if ((group.realTier.length < 2 && !loneCoversMain) || !sharedFor) return merged;
  // #2131: where the card shows a Shared stretch line for an hour's period, that hour's bar reads it, even when the
  // branches don't pass the trunk test above (TTC 123 Southbound evening: card "Shared stretch every 13", bars read 25-27).
  const trunk = trunkSparklineByHour(group.realTier, hours, sharedFor);
  return Object.fromEntries(hours.map(h => {
    const pk = periodKeyForHour(h);
    // CIV-5314 follow-up: a lone row covering the main stretch counts the main stretch's trips that hour, not its own (DRT 900
    // Saturday 5 PM: one Centennial Circle trip of its own, four on the shared stretch, so no bar while the card read every 15).
    const runs = merged[h] != null || (loneCoversMain && mainStretchTripsInHour(group.realTier, h) > 0);
    return [h, pk && sharedFor(pk) && runs ? trunk[h] : merged[h]];
  })) as Record<number, number | null>;
}

export interface HourStackSegment {
  label: string;
  headway: number;
  color: string;
  faded?: boolean;
}

/** A branch's colour, or undefined to keep its place in the stack's colour. */
export type BranchColorOf = (branch: ShapeProperties, index: number) => string | undefined;

/**
 * Compare's two cards (CIV-844): each destination keeps one colour on both. A direction's destinations across every day
 * type in the agency file, in alphabetical order, each take the next branch colour, so a destination one side doesn't
 * run (a weekday-only short turn) can't shift the other side's colours.
 */
export function stableBranchColors(features: readonly GeoJSON.Feature[] | undefined, routeShortName: string | null | undefined): BranchColorOf | undefined {
  if (!features || !routeShortName) return undefined;
  // Per direction, so one direction's destinations never push the other's along the palette.
  const byDirection = new Map<string, Set<string>>();
  for (const f of features) {
    const p = f.properties as { routeShortName?: string; headsign?: string; directionId?: number | string } | null;
    if (p?.routeShortName !== routeShortName || !p.headsign) continue;
    const dir = String(p.directionId ?? '');
    (byDirection.get(dir) ?? byDirection.set(dir, new Set()).get(dir)!).add(p.headsign);
  }
  const sorted = new Map([...byDirection].map(([dir, names]) => [dir, [...names].sort((a, b) => a.localeCompare(b))]));
  return branch => {
    const i = branch.headsign ? sorted.get(String(branch.directionId ?? ''))?.indexOf(branch.headsign) ?? -1 : -1;
    return i >= 0 ? branchStackColor(i) : undefined;
  };
}

/** One hour of a branch stack: each branch's own trips that hour, in its branch colour, faded when not selected. */
export function branchHourStack(
  branches: ShapeProperties[],
  hour: number,
  isSelected?: (branch: ShapeProperties) => boolean,
  /** A branch's colour by something steadier than its place in the stack (Compare's two cards, CIV-844). */
  colorOf?: BranchColorOf,
): HourStackSegment[] {
  // CIV-6260: the chart's key names each bus as the card's rows do ("54M · Maplewood Mall", then "54 · Downtown").
  const base = branchBase(branches.find(b => b.routeShortName)?.routeShortName ?? '');
  const lettered = namesBranches(branches) && branches.some(b => rowBranchCode(b, base) != null);
  const codes = branches.map(b => (lettered ? rowBranchCode(b, base) : null));
  return branches
    .map((branch, i) => ({
      label: withBranchCode(branch.headsign?.trim() ? feedPlaceName(branch.headsign) : `Branch ${i + 1}`, codes[i] ?? (lettered ? base : null)),
      headway: branchDisplayHourHeadway(branch, hour),
      color: colorOf?.(branch, i) ?? branchStackColor(i),
      ...(isSelected ? { faded: !isSelected(branch) } : {}),
    }))
    .filter((segment): segment is HourStackSegment & { headway: number } => segment.headway != null);
}

/**
 * A stack's bar: the direction's trips in the hour at its main stretch (stretchMeta.main.departuresByHour, the count
 * refStopHourDirections reads), as the minutes per trip the bars are drawn from (60 / trips). CIV-3615: never the
 * branches' frequencies added into one "every N" the card and stops don't show, and never the rows' own counts summed
 * (they count at each row's end stop, so branches ending together count the same trips twice). Null when the stack
 * draws no segment or the data has no count for the hour.
 */
export function stackHeadway(branches: readonly ShapeProperties[], segments: readonly unknown[], hour: number): number | null {
  if (segments.length === 0) return null;
  const trips = mainStretchTripsInHour(branches, hour);
  return trips > 0 ? minutesPerTrip(trips) : null;
}

/** A group's branches as its stack draws them: the rows, then the limited patterns. */
export function stackBranches(group: HourChartGroup): ShapeProperties[] {
  return [...group.realTier, ...group.span];
}

/**
 * The route card's hour model: one series per direction, the inline chart's series (the slower direction each hour,
 * never one direction silently), its gap colours, the primary multi-branch direction's branch stack, and one y-axis
 * top for everything the card or its full-day view can draw.
 */
export function routeHourModel<G extends HourChartGroup & { dirId?: number }>({ groups, directions, primaryMultiBranch, period, hours, colorOf, readingOf }: {
  /** The direction groups the card shows. */
  groups: G[];
  /** The route's directions, for the fallback series when no group has hours. */
  directions: ShapeProperties[];
  /** The largest multi-branch direction group, if any. */
  primaryMultiBranch: HourChartGroup | undefined;
  period: TimePeriod;
  hours: readonly number[];
  /** Branch colours by name instead of stack place (Compare, CIV-844). */
  colorOf?: BranchColorOf;
  /**
   * CIV-3890: each direction's reading (directionReading, routeCardRows), whose hour series reads the card's headline for each
   * hour's period (CIV-3515), not the branches added up. Required (CIV-3893): the chart reads a direction's number only
   * through its reading (the stamped directionReading or the function), never from the rows itself.
   */
  readingOf: (group: G) => { byHour: Record<number, number | null> };
}) {
  // CIV-3802: a direction whose rows an agency named (stretchNamedRow) is not a multi-branch direction for the chart: the
  // chart reads the route's directions as it did before the rows were split, so the card change draws no new bars.
  if (primaryMultiBranch?.realTier.some(d => d.stretchNamedRow === true)) primaryMultiBranch = undefined;
  // A period with no card rows (Pace 221 evening) draws the route's own lines; named ones read as they were before the split, on
  // the main stretch (#2175).
  const defaultSparklineDirs = sparklineSourceDirections(directionsBeforeSplit(directions), primaryMultiBranch?.realTier);
  const perDirection = groups.map(group => ({ group, byHour: readingOf(group).byHour }));
  const directionsWithHours = perDirection.filter(entry => hours.some(h => entry.byHour[h] != null));
  const defaultMerged = directionsWithHours.length > 0
    ? worstDirectionByHour(directionsWithHours.map(entry => entry.byHour), hours)
    : sparklineHeadwayByHour(defaultSparklineDirs, hours);
  const hasTrunkSparkline = !!primaryMultiBranch && shouldShowTrunkSummary(primaryMultiBranch.realTier, period);
  // Branch stacks describe the primary multi-branch direction: every hour that direction
  // runs is stacked, so whether an hour shows branch colours never depends on two series
  // landing on the same number (CIV-497).
  const primaryTrunkByHour = hasTrunkSparkline ? trunkSparklineByHour(primaryMultiBranch!.realTier, hours) : null; // only which hours have service is read
  const defaultStackedByHour = hasTrunkSparkline
    ? Object.fromEntries(hours.map(h => [h, primaryTrunkByHour![h] != null && defaultMerged[h] != null
      ? branchHourStack(primaryMultiBranch!.realTier, h, undefined, colorOf)
      : []])) as Record<number, HourStackSegment[]>
    : undefined;
  // One y-axis top for the route: the busiest hour of any bar the card or the full-day view draws (the default chart and
  // each direction). CIV-3529: a branch stack never sets a bar's height since CIV-3827 (a hovered branch shows as its share
  // of the card's bar), so the stack's own count no longer lifts the top above every bar drawn (MBTA 93: room for 3 an hour
  // over bars of 1.5).
  const scaleMaxFreq = hourChartMaxFreq([defaultMerged, ...perDirection.map(entry => entry.byHour)], hours);
  return { defaultSparklineDirs, perDirection, directionsWithHours, defaultMerged, hasTrunkSparkline, defaultStackedByHour, scaleMaxFreq };
}
