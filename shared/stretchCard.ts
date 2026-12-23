/**
 * Route cards and lists read the frequency-focus fields (pipeline/tripSets.ts) so they agree with the map's filter:
 * the route's filter value per period, whether it runs in the period, and the D1 range ("every 8–25"). Rows come from the
 * stretches: one for the direction's main stretch and one for each tail; variants (short turns) are never destination rows.
 * Every function returns nothing special when the fields are absent, so a route without them keeps today's behaviour.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { hourlyHeadways } from './routeReadingFields';
import { hasDirectionPeriodService } from './rowHeadwayRules';
import { rowReadsPeriodEdge } from './periodEdgeWords';
import { departuresInPeriodClockHours } from './routeRuns';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { directionStretch, rowStretch, tailStretches } from './measuringStop';

type PeriodKey = Exclude<TimePeriod, 'all'>;

// CIV-4109: the route contract, the one-gap flags, the period-edge words and hasRegularServiceInPeriod moved out; the names still imported from here are re-exported.
export { tailNotThroughPeriod } from './periodEdgeWords';
export { routeContract, routeFilterContract, routeFilterAllDayContract, isOneGapRow, type RouteContract } from './routeContract';
export { hasRegularServiceInPeriod } from './regularService';

/** True when every feature of the direction carries a stretch role (the stamp is on every feature of a route-day or none). */
export function hasStretchRoles(features: readonly ShapeProperties[]): boolean {
  return features.length > 0 && features.every(f => f.stretchRole != null);
}

/** CIV-321 S2: one card row per stretch, from the pipeline's stretchMeta (for a feature that draws several stretches, S4). */
export interface StretchRow {
  role: 'main' | 'tail';
  index: number;
  refStop: string;
  /** The stretch's own value in the period (same rules as a whole route): a number, null for no value, undefined on older data. */
  value: number | null | undefined;
  /** The row reads "Irregular" (#955: one gap, or under three departures), never its wait as "every N". */
  noRegular: boolean;
}

/** A shared value at or under this share of a row's own value is materially better than it (the Combined rule). */
export const SHARED_STRETCH_RATIO = 0.65;

/** The shared section is materially better than the typical branch: worth its own row ("Shared stretch every N"). */
export function trunkBeatsBranches(trunk: number, terminal: number): boolean {
  return trunk <= terminal * SHARED_STRETCH_RATIO && terminal / trunk <= 4;
}

/** The stretch rows a feature's stretchMeta describes, main first then tails in order. Empty on data without it. */
export function stretchRowsFromMeta(f: ShapeProperties, period: TimePeriod): StretchRow[] {
  if (period === 'all') return [];
  const key = period as PeriodKey;
  const row = (role: StretchRow['role'], index: number, m: { refStop: string; period?: Partial<Record<PeriodKey, number | null>>; noRegular?: PeriodKey[] }): StretchRow => {
    const noRegular = m.noRegular?.includes(key) ?? false;
    return { role, index, refStop: m.refStop, value: m.period ? (noRegular ? null : (m.period[key] ?? null)) : undefined, noRegular };
  };
  const main = directionStretch(f);
  return [...(main ? [row('main', 0, main)] : []), ...tailStretches(f).map((t, i) => row('tail', i, t))];
}

/**
 * CIV-4732: a row an agency setting names, whose card Ryan approved as it stands: an origin row (originOwnTripRows,
 * convergingOriginRows), a named stretch row (endSectionRows) or a Brampton branch line (branchLinesUnderNoNumberTrunk).
 */
export const agencyNamedRow = (p: ShapeProperties): boolean =>
  p.originRowStays === true || p.originRowOwnTrips === true || p.stretchNamedRow === true || p.branchLinesUnderNoNumberTrunk === true;

/**
 * The features that become destination rows for one direction: the main stretch's feature and one per tail. When several
 * features share a role and index, one with trips in the period beats one without (CIV-4732), and one that runs regularly beats
 * one that barely runs (CIV-4797), and one with its own number and more trips beats one that borrows its number (CIV-6844; none of the
 * three on rows an agency setting names, agencyNamedRow), then the one that draws the most stops wins, then the one that runs through more of the
 * period (its longest full-period wait), then the faster one. Variants get no row. #1526: TTC 110's two Long Branch
 * patterns tie on stops and midday median, and input order picked the 30th Street one, which skips 9:00 to 14:00.
 * `forList`: the route lists and the hide setting pick as they did before CIV-6844, whose rule is for the card's rows only.
 */
export function stretchRowFeatures(features: readonly ShapeProperties[], period: TimePeriod, forList = false): ShapeProperties[] {
  const best = new Map<string, ShapeProperties>();
  const stops = (p: ShapeProperties) => p.stopOrder?.length ?? 0;
  const coverage = (p: ShapeProperties) => (period !== 'all' ? p.periodCoverageHeadway?.[period] : null) ?? Infinity;
  const speed = (p: ShapeProperties) => (period !== 'all' ? p.headwayByPeriod?.[period] : p.headway) ?? Infinity;
  // CIV-4732 (accuracy first; CIV-4450, TransLink 321 weekday late): a feature with trips in the period beats one with none,
  // before stop count, so a row never names a destination no bus reaches then (Scott Rd, last trip 7:21 PM) over one that
  // runs (Surrey Central). Rows an agency setting names (origin rows, named stretch rows, Brampton's branch lines) keep the
  // order Ryan approved them in.
  // The card reads every row at its map stop first (readCardAtMapStop), which puts the stretch's figures on headwayByPeriod and
  // departuresByHour; a pattern's own trips are on ownHeadwayByPeriod / ownDeparturesByHour (as rowOwnPeriodNumber reads them).
  const ownHeadway = (p: ShapeProperties) => (period !== 'all' ? (p.ownHeadwayByPeriod ?? p.headwayByPeriod)?.[period] : null);
  const ownTrips = (p: ShapeProperties) => (period !== 'all' ? departuresInPeriodClockHours([{ departuresByHour: p.ownDeparturesByHour ?? p.departuresByHour }], period) : 0);
  const mostAtOneStop = (p: ShapeProperties) => (period !== 'all' ? Object.values(p.stopOwnDepartures ?? {}).reduce((most, own) => Math.max(most, own?.[period] ?? 0), 0) : 0);
  const passesAnyStop = (p: ShapeProperties) => mostAtOneStop(p) >= MIN_SCHEDULE_DEPARTURES;
  // CIV-6844 (accuracy first, #2056): where both run, the one with a number of its own and more of its own trips beats one whose number is
  // borrowed from the buses it shares the road with (OC Transpo 566 weekday AM: 9 trips to Carling Campus, every 16, over 3 to Innovation).
  const hasOwnNumber = (p: ShapeProperties) => period !== 'all' && !p.noOwnServiceByPeriod?.includes(period) && ownHeadway(p) != null;
  const tripsRun = (p: ShapeProperties) => Math.max(ownTrips(p), mostAtOneStop(p));
  const beatsBorrowed = (p: ShapeProperties, other: ShapeProperties) => hasOwnNumber(p) && !hasOwnNumber(other) && tripsRun(p) > tripsRun(other);
  const noBusAtAll = (p: ShapeProperties) =>
    period !== 'all' && p.stopOwnDepartures != null && (p.ownDeparturesByHour ?? p.departuresByHour) != null && ownTrips(p) === 0 && mostAtOneStop(p) === 0;
  // CIV-4797 (accuracy first): a pattern that runs regularly in the period (a number of its own, or MIN_SCHEDULE_DEPARTURES
  // trips) beats one that barely runs (Calgary MAX Purple weekday AM: 1 trip to Chestermere against every 20 to East Hills).
  const runs = (p: ShapeProperties): 0 | 1 | 2 => {
    if (period === 'all') return 0;
    // #2056: a pattern with under MIN_SCHEDULE_DEPARTURES of its own buses then carries its neighbours' number, pooled on the stretch: TTC 87
    // weekday AM kept "via East York Acres", with no buses, over Main Street, every 10. The pipeline marks those periods (noOwnServiceByPeriod),
    // but not one the stretch starts or ends in (TTC 87 Sunday AM: none before 9:32), so there a pattern with no bus at all, by its own
    // hours and at every stop, borrows too. One with a bus or two keeps its place there: its number can be its own.
    // A marked one still counts as running where that many of its own buses pass any one of its stops: trips are counted at their start,
    // so a long trip's first ones fall outside the period (Victoria 61 to Grant & W Coast, NJT 606 to Princeton).
    // Overnight stays as it was: its number is the direction's night verdict, not a row's (TTC 334 to Kennedy, Sunday, would read "every 17").
    const borrowed = period !== 'overnight' && (p.noOwnServiceByPeriod?.includes(period) ? !passesAnyStop(p) : noBusAtAll(p));
    const ownNumber = borrowed ? null : ownHeadway(p);
    if (ownNumber != null || ownTrips(p) >= MIN_SCHEDULE_DEPARTURES) return 2;
    return Number.isFinite(coverage(p)) || ownTrips(p) > 0 ? 1 : 0;
  };
  for (const f of features) {
    if (f.stretchRole !== 'main' && f.stretchRole !== 'tail') continue;
    const key = `${f.stretchRole}:${f.stretchIndex ?? 0}`;
    const current = best.get(key);
    if (!current) { best.set(key, f); continue; }
    if (!agencyNamedRow(f) && !agencyNamedRow(current) && runs(f) !== runs(current)) { if (runs(f) > runs(current)) best.set(key, f); continue; }
    // Not overnight: the number there is the direction's night verdict, no row's own.
    if (!forList && period !== 'overnight' && !agencyNamedRow(f) && !agencyNamedRow(current) && runs(f) === 2) {
      if (beatsBorrowed(f, current)) { best.set(key, f); continue; }
      if (beatsBorrowed(current, f)) continue;
    }
    if (stops(f) !== stops(current)) { if (stops(f) > stops(current)) best.set(key, f); continue; }
    if (coverage(f) !== coverage(current)) { if (coverage(f) < coverage(current)) best.set(key, f); continue; }
    if (speed(f) < speed(current)) best.set(key, f);
  }
  return [...best.values()].sort((a, b) => (a.stretchRole === b.stretchRole ? (a.stretchIndex ?? 0) - (b.stretchIndex ?? 0) : a.stretchRole === 'main' ? -1 : 1));
}

/**
 * A direction whose features are all variants (short turns, part-day patterns) still gets one row, read from the direction's
 * filter value, never from the pattern's own numbers. The variant that draws the most stops stands for it.
 */
export function variantOnlyRow(features: readonly ShapeProperties[]): ShapeProperties | undefined {
  if (features.length === 0 || features.some(f => f.stretchRole === 'main' || f.stretchRole === 'tail')) return undefined;
  return [...features].sort((a, b) => (b.stopOrder?.length ?? 0) - (a.stopOrder?.length ?? 0))[0];
}

/** The direction's filter value for a variant-only row: a number, or null for no regular cadence. Undefined when absent. */
export function variantRowHeadway(f: ShapeProperties, period: TimePeriod): number | null | undefined {
  if (f.stretchRole !== 'variant' || period === 'all') return undefined;
  return f.directionFilterHeadwayByPeriod?.[period as PeriodKey];
}

/**
 * #1277: a branch that does not run through the period keeps its row when the row's until or from words are true of its own
 * trips: the edge was read on the branch's own stretch, and the branch has departures of its own in the period. An edge read
 * on a stretch other rows share can be another branch's trips (OC Transpo 25 Sunday AM: the first two trips from 7:25 go to
 * Blair, not Carson's; TTC 130 late: no trip runs via Maybrook), so such a row stays hidden, as #1115 has it.
 */
export function notThroughRowSaysWhen(f: ShapeProperties, period: TimePeriod): boolean {
  return f.stretchPeriodEdge?.[period as PeriodKey]?.stretch !== undefined && rowReadsPeriodEdge(f, period);
}

/**
 * CIV-1588 (#728 follow-up): a row's own steadiness when it reads no stretch values: a variant whose trips all run the main
 * stretch in the period takes the main stretch's verdict; otherwise the feature's own flag (measured at its far terminal).
 */
export function ownRowSteady(f: ShapeProperties, period: PeriodKey): boolean | undefined {
  return f.stretchMainConsistent?.[period] ?? f.headwayByPeriodSustained?.[period];
}

/** CIV-995 (a): the values one card row reads for a period, from its stretch or, on older data, from its own feature. */
export interface StretchRowReading {
  /** 'stretch': over every trip at the row's stretch reference stop; 'feature': the feature's own headsign values (old data). */
  source: 'stretch' | 'feature';
  /** The row's settled reading, only where it runs through the period ('feature': headwayByPeriod). */
  cadence: number | null;
  /** The longest gap inside the period ('stretch': no clipped window edges; 'feature': maxGapByPeriod, edges included). */
  longestGap: number | null;
  /** Whether the settled steadiness test calls the period steady (null when unknown). */
  consistent: boolean | null;
  /** Sparkline hour headways. */
  hourly: Partial<Record<number, number | null>> | undefined;
}

/** The row's stable slot ID: "main:0" or "tail:<index>"; null for a variant or a feature without a stretch role. */
export function stretchSlotKey(f: ShapeProperties): string | null {
  return f.stretchRole === 'main' || f.stretchRole === 'tail' ? `${f.stretchRole}:${f.stretchIndex ?? 0}` : null;
}

/**
 * CIV-995 (a): the shared selector for a row's period values. It reads the stretch's own values (stretchMeta rows) for the
 * row's slot, and falls back to the feature's own values when the data has none (before the CIV-995 rebuild, or a
 * variant). Nothing on the card reads it yet; step (b) switches the rows, hover and notices over to it.
 */
export function stretchRow(f: ShapeProperties, period: TimePeriod): StretchRowReading | null {
  if (period === 'all') return null;
  const key = period as PeriodKey;
  const slot = rowStretch(f);
  const rows = slot?.rows;
  if (rows) {
    return { source: 'stretch', cadence: rows.cadence[key] ?? null, longestGap: rows.longestGap[key] ?? null, consistent: rows.consistent.includes(key), hourly: rows.hourly };
  }
  return {
    source: 'feature',
    cadence: f.headwayByPeriod?.[key] ?? null,
    longestGap: f.maxGapByPeriod?.[key] ?? null,
    consistent: ownRowSteady(f, key) ?? null,
    hourly: hourlyHeadways(f, 'row'),
  };
}

/**
 * CIV-995 (b): the stretch reading a main or tail row's value uses, or null to keep the row's own values. Only where the
 * stretch publishes a cadence for the period (steady, runs through, the map's value), has a regular cadence in it and every one
 * of the row's trips in the period runs it; a limited (span-tier) row keeps reading limited. rowTrips then applies the row's
 * display guards (rowStretchValue).
 */
export function rowStretchReading(f: ShapeProperties, period: TimePeriod): StretchRowReading | null {
  if (f.tier === 'span' || period === 'all') return null;
  const r = stretchRow(f, period);
  if (r?.source !== 'stretch' || r.cadence == null) return null;
  // A stretch whose row reads Irregular in the period (one gap, or under three departures, #955) gives no cadence.
  const slot = rowStretch(f);
  if (!slot || slot.noRegular?.includes(period as PeriodKey)) return null;
  // Every one of the row's own trips in the period runs its stretch (the pipeline's stretchRowPeriods, from trip ids), so the
  // stretch's number never stands for a row that also runs elsewhere (TTC 73 weekday to Royal York). Data without it: own trips.
  return f.stretchRowPeriods?.includes(period as PeriodKey) ? r : null;
}


/**
 * #1823 (CIV-1959 B3 in DECISIONS: the trunk reads "Shared stretch every N" and each branch gets its own line): a main or tail
 * row whose stretch another destination's row also runs in the period, in a direction with a branch. The stretch's number
 * then counts buses that never reach this row's destination (TransLink 9 westbound: "to Granville St" read the Broadway trunk's
 * every 8, pooled with the Alma St and UBC trips), so the row reads its own trips and the trunk's number
 * goes on the Shared stretch row (stretchSharedHeadway). A period its own trips aren't steady in keeps CIV-1074 2a (rowTrips). Short turns (variants) are no destination row, and a main stretch two
 * patterns share with no branch is #1185's (pooledMainStretch): neither counts here. `directionFeatures` is every feature of
 * the row's direction. False on data without stretchCovers.
 */
export function rowStretchRunByOthers(d: ShapeProperties, directionFeatures: readonly ShapeProperties[], period: TimePeriod): boolean {
  if (period === 'all' || (d.stretchRole !== 'main' && d.stretchRole !== 'tail')) return false;
  const slot = d.stretchRole === 'main' ? 'main' : d.stretchIndex ?? 0;
  // CIV-3808: an origin row of a direction the agency names (convergingOriginRows) is told apart by its origin as well as its headsign.
  const destination = (f: ShapeProperties) => `${(f.headsign ?? '').trim().toLowerCase()}${f.originRowOwnTrips ? `::${(f.routeVariant ?? '').trim().toLowerCase()}` : ''}`;
  const others = directionFeatures.some(o => o !== d
    && o.stretchRole === 'tail'
    && o.stretchCovers?.includes(slot) === true
    && destination(o) !== destination(d)
    && hasDirectionPeriodService(o, period));
  if (!others) return false;
  // Only where the stretch really has more departures in the period than the row's own: with the same trips, its reading is
  // the row's own (SDMTS 227 evening, every trip to Iris Ave: the stretch's 30, not a re-read 20 that the 30s after 8:22 PM undercut).
  const stretch = rowStretch(d);
  if (!stretch?.departuresByHour || !d.departuresByHour) return true;
  // CIV-4138 (#2146 card side): hours read as isHourInPeriod does, so a stretch or row keying 5 AM as 5 counts it in Overnight.
  return departuresInPeriodClockHours([stretch], period) > departuresInPeriodClockHours([d], period);
}

/**
 * CIV-4280: the share of its stretch's departures in the period that are the row's own (row / stretch, at most 1), or null where
 * the row has no stretch or the data has no departures to compare.
 */
export function rowStretchTripShare(d: ShapeProperties, period: TimePeriod): number | null {
  if (period === 'all' || (d.stretchRole !== 'main' && d.stretchRole !== 'tail')) return null;
  const stretch = rowStretch(d);
  // CIV-4411: the row's own trips, kept by readCardAtMapStop when it swaps in the stretch's.
  const ownByHour = d.ownDeparturesByHour ?? d.departuresByHour;
  if (!stretch?.departuresByHour || !ownByHour) return null;
  const total = departuresInPeriodClockHours([stretch], period);
  return total > 0 ? Math.min(1, departuresInPeriodClockHours([{ departuresByHour: ownByHour }], period) / total) : null;
}
