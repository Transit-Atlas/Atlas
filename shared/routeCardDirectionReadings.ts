import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { mainStretchEdge } from './effectiveHeadway';
import { cardStretchLine, dirIdNum, groupTrunkHeadway, sharedStretchHeadway, shouldShowTrunkSummary, stretchSharedHeadway } from './routeCardTrunk';
import { hasStretchRoles, stretchRowFeatures } from './stretchCard';
import { isOnDemandRoute } from './onDemandRoute';
import { anyTrunkPieceTreatments, directionPieceTreatments } from './branchReadings';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { noServiceInPeriodText } from './noticeCopy';
import { formatPeriodRangeLong, SPARKLINE_HOURS, TIME_PERIODS } from './config';
import { buildDirectionGroups, type RouteCardDirectionGroup } from './routeCardDirectionGroups';
import { copyPeriodEdge, edgeHasTimes, type PeriodEdge } from './periodEdge';
import { directionStretch } from './measuringStop';
import { PERIOD_MINUTES } from './rules/periods';
import { ownDeparturesInPeriod, rowShowsNothing } from './ownDepartures';
import { partWeekRowsLeavingIn } from './partWeekRows';
import { heldToBestPart } from './combinedService';
import { rowTrips } from './rowTrips';
import { directionHourSeries, type SharedStretchIn, type SharedStretchReading } from './hourChartModel';
import { type CardRow, type CardGroup } from './routeCardRowTypes';

interface DirectionSharedStretchParts {
  groupShared: { headway: number; stopIds: string[] } | null;
  stretchShared: number | null;
  sharedEdge: ReturnType<typeof sharedStretchEdge>;
  hasCoreSummary: boolean;
  /** The row's number before the branch readings (CIV-1959) replace it. */
  coreHeadway: number | null;
}

interface SharedStretchContext {
  agencyFeatures?: readonly GeoJSON.Feature[];
  maxHeadway: number;
  stretchMode: boolean;
  nightView: boolean;
  /** CIV-6820: read for the route lists, which keep their own words: no line the card alone adds (cardStretchLine). */
  forLists?: boolean;
}

function directionSharedStretchParts(group: RouteCardDirectionGroup, period: TimePeriod, ctx: SharedStretchContext): DirectionSharedStretchParts {
  const { agencyFeatures, maxHeadway, stretchMode, nightView } = ctx;
  // CIV-82: real pooled departures replace the reciprocal-of-medians estimate when the
  // data has them ("Shared stretch every N"; branch rows keep each branch's own M).
  const groupShared = stretchMode ? null : sharedStretchHeadway(agencyFeatures, group.realTier, period, maxHeadway);
  // CIV-937: with stretch data, the shared main stretch's own value ("Shared stretch every 15") above the branch rows.
  // CIV-6820: or, on the card, where its rows leave the stretch's buses out.
  const cardLine = stretchMode && !nightView && ctx.forLists !== true ? cardStretchLine(group, period) : null;
  const stretchShared = stretchMode && !nightView ? stretchSharedHeadway(group, period) ?? cardLine?.headway ?? null : null;
  // CIV-1251 row 8 (Ryan, 2026-11-01): branches that take turns on a shared stretch that starts late or ends early. The
  // Shared stretch row carries the stretch's own edge ("Shared stretch every 15 min from 8:07 AM", TTC 110 Sunday AM) and
  // each branch row its own; the branches never read the shared one (rowReadsPeriodEdge).
  const sharedEdge = sharedStretchEdge(group, period, stretchMode && !nightView) ?? cardLine?.edge;
  // A shared or combined value is a daytime reading: none on the Night card (CIV-934).
  const hasCoreSummary = !nightView && (stretchMode ? stretchShared != null || sharedEdge != null : groupShared != null || shouldShowTrunkSummary(group.realTier, period));
  const coreHeadway = sharedEdge?.every ?? groupShared?.headway ?? stretchShared ?? (hasCoreSummary
    ? groupTrunkHeadway(group.realTier, period === 'all' ? 'midday' : period)
    : null);
  return { groupShared, stretchShared, sharedEdge, hasCoreSummary, coreHeadway };
}

/**
 * CIV-1959 B3: a direction's trunk and branch pieces for a period (the pieceReadings data), with the slots the card keeps a
 * line for. Null pieces where the data names none. Only read when branch readings are on, in stretch mode, off the Night card.
 */
function directionBranchPieces(group: RouteCardDirectionGroup, period: TimePeriod, limitedTrunk = false) {
  const slotFeatures = stretchRowFeatures(group.directionFeatures ?? [], period, group.forList).filter(d => d.stretchRole === 'tail');
  // A branch with a feature of its own is named by it. One with none (#1636) is named by the pipeline's `to` (its terminus: a headsign, else a stop
  // name), the same "to <place>" row; a branch with neither (an origin leg, say) has no line, as today. With none that can be named, the card keeps today's rows.
  // CIV-3777 (limitedTrunk, Brampton only): a trunk with no number still lets its branches read their own lines.
  // CIV-8259: so does an on-demand direction's, which has no wait anywhere: its card keeps a line for each destination.
  const treatments = limitedTrunk || group.directionFeatures?.some(isOnDemandRoute) ? anyTrunkPieceTreatments(group.directionFeatures, period) : directionPieceTreatments(group.directionFeatures, period);
  const hasSlot = (index: number) => slotFeatures.some(d => (d.stretchIndex ?? 0) === index);
  const named = treatments && new Map([...treatments.branches].filter(([index]) => hasSlot(index) || treatments.names.has(index)));
  const pieces = treatments && named && named.size > 0 ? { ...treatments, branches: named } : null;
  return { slotFeatures, hasSlot, pieces };
}

/**
 * CIV-3890 (refactor P4-a): a direction's reading for a period, the one place the route card's headline and its hour chart
 * come from.
 * - `headline`: what the direction's "Shared stretch" line stands for, or null where the card has none: its number and, where
 *   the card words a late start or early end ("every 30 min until 12:11 AM"), that edge. The trunk line's reading when the
 *   branch readings give one (CIV-1959), else the row's own value (CIV-82, CIV-937, CIV-1251).
 * - `byHour`: the direction's hourly series, as every hour chart draws it (directionHourSeries): each hour of a period where
 *   the card has a line reads that period's headline (CIV-3515), so the chart never adds the branches' waits up itself.
 * With `headlineIn` (directionReadings), the headline is the card's for that direction and period, from the groups the card
 * builds for the period; without it, it is read from `group` itself (the card's own rows, buildRouteCardModel).
 */
export interface DirectionReading {
  readonly headline: SharedStretchReading | null;
  readonly byHour: Record<number, number | null>;
}

export interface DirectionReadingContext extends SharedStretchContext {
  branchReadings?: boolean;
  /** The chart's hours (default SPARKLINE_HOURS). */
  hours?: readonly number[];
  /** Each period's headline for a direction, for the hours of other periods (directionReadings). */
  headlineIn?: SharedStretchIn;
}

/** The working behind a direction's headline, which the card's rows read too: the row parts and the branch pieces. */
export function directionHeadlineWork(group: RouteCardDirectionGroup, period: TimePeriod, ctx: DirectionReadingContext) {
  const parts = directionSharedStretchParts(group, period, ctx);
  const branch = (ctx.branchReadings ?? BRANCH_READINGS_ENABLED) && ctx.stretchMode && !ctx.nightView ? directionBranchPieces(group, period) : null;
  // CIV-3777: a trunk with no number is never the headline, whatever the branches read.
  const pieces = branch?.pieces && branch.pieces.trunk.t !== 'limited' ? { ...branch.pieces, trunk: branch.pieces.trunk } : null;
  const raw: SharedStretchReading | null = pieces
    ? { headway: pieces.trunk.v, ...(pieces.trunk.t === 'tail' ? { edge: copyPeriodEdge(pieces.trunk) } : {}) }
    : parts.hasCoreSummary && parts.coreHeadway != null
      ? { headway: parts.coreHeadway, ...(parts.sharedEdge ? { edge: copyPeriodEdge(parts.sharedEdge) } : {}) }
      : null;
  // CIV-5418 (Ryan picked 1): the Shared stretch line never reads worse than its best route alone, by the map's own rule
  // (heldToBestPart, CIV-1092): RTD 15 westbound, weekday Late, read "every 89 min" beside its one branch's every 15. Only rows
  // that run the whole stretch count; a line worded with its own edge keeps it.
  // A line already worded with its edge ("every 15 min until 12:43 AM, then every 30 min") says how its trips run; it stays as it is.
  const readings = raw && !raw.edge && period !== 'all' && !ctx.nightView ? wholeStretchReadings(group, period) : [];
  const best = readings.length ? heldToBestPart(raw!.headway, readings.map(r => r.wait)) : null;
  // CIV-5418 (Ryan's word-for-word OK, 2026-12-14): "if service ends early in a period, it reads 'every N until [time]'": where
  // the stretch's last (or first) departure falls inside the period, the held figure carries that time, in the shared edge words.
  const part = best?.fromPart && best.wait != null ? readings.find(r => r.wait === best.wait) : undefined;
  const edged = part ? heldEdge(group, period, best!.wait!) : {};
  const held = part ? { headway: best!.wait!, ...('edge' in edged ? edged : part.words ? { words: part.words } : {}) } : null;
  const headline: SharedStretchReading | null = held ?? raw;
  // CIV-3777 (Brampton and TransLink 314 only, CIV-4956; feature branchLinesUnderNoNumberTrunk): where the trunk has no number, the card's rows still
  // read each branch's own line; the headline above never does.
  const rowBranch = branch?.pieces || !branch || !(group.directionFeatures ?? group.realTier).some(f => f.branchLinesUnderNoNumberTrunk === true)
    ? branch
    : directionBranchPieces(group, period, true);
  return { parts, branch, rowBranch, headline };
}

/**
 * CIV-5418: the words a held line carries, so it never claims the best route's figure for hours it doesn't run: the stretch's own
 * end or start inside the period (its span at the stretch's stop), else the best route's own start or end words (its own reading's start or end, rowTrips' partPeriodEdge,
 * GO 21 westbound evening: every 30 from 8:44 PM, after a gap in service).
 */
function heldEdge(group: RouteCardDirectionGroup, period: TimePeriod, every: number): { edge: PeriodEdge } | Record<string, never> {
  return stretchSpanEdge(group, period, every);
}

/** CIV-5418: the stretch's own end (or start) inside the period, from its first and last departure at its stop (stretchMeta span), as an edge. */
function stretchSpanEdge(group: RouteCardDirectionGroup, period: TimePeriod, every: number): { edge: PeriodEdge } | Record<string, never> {
  if (period === 'all') return {};
  const span = (group.realTier.map(d => directionStretch(d)).find(m => m?.span) as { span?: { first?: number; last?: number } } | null | undefined)?.span;
  const { start, end } = PERIOD_MINUTES[period as PeriodKey];
  // Only an end (or start) more than one wait from the period's edge is early: a last bus at 10:56 PM in an evening that ends at
  // 11 PM isn't an early end, and 145 of the first dry run's 428 edges were that close.
  if (span?.last != null && span.last > start && span.last < end - every) return { edge: { until: span.last, every } };
  if (span?.first != null && span.first > start + every && span.first < end) return { edge: { from: span.first, every } };
  return {};
}

/**
 * CIV-5418: the readings of the rows that run the whole stretch, as their card rows show them: a steady figure, or a figure with
 * its own start or end time (partPeriodEdge, kept to word the held line); a row with other words counts by the figure its words
 * give ("every 15 min, with one 30 min gap": 15), never a number it doesn't show.
 */
function wholeStretchReadings(group: RouteCardDirectionGroup, period: TimePeriod): { wait: number; words?: string }[] {
  return group.realTier
    .filter(d => d.stretchRole === 'main' || (d.stretchCovers ?? []).includes('main'))
    .flatMap((d): { wait: number; words?: string }[] => {
      const t = rowTrips(d, period, { ownTrips: true });
      // A row whose own words are a start or end time reads them at its own stop, not the stretch's (SEPTA 99 eastbound weekday PM
      // peak: "every 26 until 5:55 PM" at its last stop, while the stretch's stop runs every 35 to 6:24 PM), so it holds nothing: the
      // held line is worded only from the stretch's own span (stretchSpanEdge).
      if (t.partPeriodEdge && edgeHasTimes(t.partPeriodEdge)) return [];
      // The figure the row shows: its words' own "every" where it has words ("every 15 min, with one 30 min gap": 15).
      const shown = t.partPeriodEvery ?? t.value;
      // GO 21 eastbound weekday midday: held to "every 23 min, with one 55 min gap", the words come too (accuracy first).
      return shown != null ? [{ wait: shown, ...(t.partPeriod ? { words: t.partPeriod } : {}) }] : [];
    });
}

/**
 * CIV-3886 (refactor P4-c): a direction's headline for a period as the pipeline stamped it (directionReading, CIV-3885), or
 * undefined where the card works it out itself: a release without the stamp or without that period, or a view other than
 * the one it was stamped for (a frequency filter, the night view, no agency file, branch readings other than the default).
 * The stamp may sit on every feature of the direction or only its first, so any of the group's features can carry it.
 */
export function stampedHeadline(
  group: RouteCardDirectionGroup,
  period: TimePeriod,
  view: { maxHeadway: number; nightView: boolean; agencyFeatures?: readonly GeoJSON.Feature[]; branchReadings?: boolean },
): SharedStretchReading | null | undefined {
  if (view.maxHeadway !== Infinity || view.nightView || !view.agencyFeatures) return undefined;
  if ((view.branchReadings ?? BRANCH_READINGS_ENABLED) !== BRANCH_READINGS_ENABLED) return undefined;
  const stamped = [...(group.directionFeatures ?? []), ...group.realTier, ...group.span].find(f => f.directionReading)?.directionReading;
  if (!stamped || !(period in stamped)) return undefined;
  const s = stamped[period as PeriodKey | 'all'];
  return s ? { headway: s.headway, ...(s.edge ? { edge: copyPeriodEdge(s.edge) } : {}), ...(s.words ? { words: s.words } : {}) } : null;
}

/** A direction's reading for a period (see DirectionReading). Each part is worked out when first read. */
export function directionReading(group: RouteCardDirectionGroup, period: TimePeriod, ctx: DirectionReadingContext): DirectionReading {
  let headline: SharedStretchReading | null | undefined;
  let byHour: Record<number, number | null> | undefined;
  return {
    get headline() {
      if (headline === undefined) headline = ctx.headlineIn ? ctx.headlineIn(group.dirId, period as PeriodKey) : directionHeadlineWork(group, period, ctx).headline;
      return headline;
    },
    get byHour() { return (byHour ??= directionHourSeries(group, period, ctx.hours ?? SPARKLINE_HOURS, ctx.headlineIn)); },
  };
}

/**
 * CIV-1251 row 8: the shared main stretch's own edge for a direction whose rows are branches (no main row reads it), or
 * undefined. A direction with a main row keeps the edge on that row.
 */
export function sharedStretchEdge(group: RouteCardDirectionGroup, period: TimePeriod, stretchMode: boolean) {
  if (!stretchMode || period === 'all' || group.realTier.some(d => d.stretchRole === 'main')) return undefined;
  if (!(group.directionFeatures ?? []).some(d => d.stretchRole === 'tail')) return undefined;
  for (const d of group.directionFeatures ?? []) {
    const edge = mainStretchEdge(d, period);
    if (edge) return edge;
  }
  return undefined;
}

/** CIV-1251 row 8: the route card's Shared stretch time for one direction, from the route's features for the day, for the stop card. */
export function routeCardSharedStretchEdge(features: readonly ShapeProperties[], directionId: number, period: TimePeriod) {
  if (period === 'all' || !hasStretchRoles(features)) return undefined;
  const group = buildDirectionGroups({ directions: [...features] }, period).find(g => g.dirId === directionId);
  return group ? sharedStretchEdge(group, period, true) : undefined;
}

/**
 * CIV-6822 (Atlas-Internal#2046): a row with no figure whose part-week trip runs in the period, by the data, reads the card's word for no
 * regular number ("Irregular"), as a row that has only such trips already does. It had shown its name alone (AVTA 94, weekday 9 AM-3 PM).
 */
export function partWeekRowsWorded(groups: CardGroup[], period: TimePeriod, word: string): { groups: CardGroup[]; worded: boolean } {
  if (period === 'all') return { groups, worded: false };
  let worded = false;
  const wordless = (r: CardRow) => !r.night && partWeekRowsLeavingIn([r.feature], period as PeriodKey).length > 0 && rowShowsNothing(r.display(null).value);
  const out = groups.map(g => (!g.rows.some(wordless) ? g : { ...g, rows: g.rows.map(r => {
    if (!wordless(r)) return r;
    worded = true;
    return { ...r, display: (hour: number | null) => { const d = r.display(hour); return { ...d, value: { ...d.value, isLimited: true }, limitedLabel: word }; } };
  }) }));
  return { groups: out, worded };
}

/**
 * #2103 (CIV-3800): a direction whose every row runs that day but has none of its own trips in the period, and shows no
 * figure, keeps its rows, each reading the period's no-trips words ("to Sud: No trips from 3–7 PM", STM 480 weekday PM
 * peak, whose Sud trips all run 6:45–10:17 AM), as the direction notice and the stop card say it (CIV-1251), instead of a
 * blank row. Rows stay visible (Ryan, CIV-3676). Only on a card that runs in the period; a direction with no trips all
 * day is left as it is (a separate question).
 */
export function noTripsInPeriodGroups(groups: CardGroup[], period: TimePeriod): CardGroup[] {
  const window = TIME_PERIODS.find(p => p.key === period);
  if (period === 'all' || !window) return groups;
  const shows = (r: CardRow) => { const v = r.display(null).value; return !r.night && (v.headway != null || v.isLimited || v.rowNoRegular); };
  const idle = (g: CardGroup) => g.hasVisibleRows && g.rows.length > 0 && g.spanRows.length === 0 && g.shared?.headway == null && g.rows.every(r => {
    const f = r.feature;
    if (r.night || !f.departuresByHour || !(f.departuresInDay ?? 0)) return false;
    return ownDeparturesInPeriod(f.departuresByHour as Record<string, number>, period as PeriodKey) === 0 && !shows(r);
  });
  const text = noServiceInPeriodText(formatPeriodRangeLong(window.startHour, window.endHour));
  // CIV-3808 (agency setting convergingOriginRows): an origin row with no trips of its own in the period, beside rows that show a figure, keeps its
  // row and reads the same no-trips words (never "Irregular"), whichever of the direction's origins it is.
  const originIdle = (r: CardRow) => {
    const f = r.feature;
    return !!f.originRowOwnTrips && !r.night && !!f.departuresByHour && (f.departuresInDay ?? 0) > 0
      && ownDeparturesInPeriod(f.departuresByHour as Record<string, number>, period as PeriodKey) === 0;
  };
  const sayNoTrips = (r: CardRow): CardRow => ({ ...r, display: (hour: number | null) => {
    const d = r.display(hour);
    return { ...d, value: { ...d.value, isLimited: true }, limitedLabel: text, singleLine: true };
  } });
  return groups.map(g => {
    if (g.rows.some(originIdle)) return { ...g, rows: g.rows.map(r => (originIdle(r) ? sayNoTrips(r) : r)) };
    if (!idle(g) || !groups.some(o => o !== g && (o.shared?.headway != null || o.rows.some(shows)))) return g;
    return { ...g, rows: g.rows.map(r => ({ ...r, display: (hour: number | null) => {
      const d = r.display(hour);
      return { ...d, value: { ...d.value, isLimited: true }, limitedLabel: text, singleLine: true };
    } })) };
  });
}

/**
 * A route's direction readings, for the hour chart and its checks: `of` reads a direction group the card shows, and
 * `headlineIn` gives each direction's headline in each period, over the direction groups the card builds for that period
 * (`groupsFor`).
 */
export function directionReadings(input: {
  directions: ShapeProperties[];
  agencyFeatures?: readonly GeoJSON.Feature[];
  maxHeadway: number;
  nightView: boolean;
  groupsFor: (period: TimePeriod) => RouteCardDirectionGroup[];
  branchReadings?: boolean;
  hours?: readonly number[];
}): { headlineIn: SharedStretchIn; of: (group: RouteCardDirectionGroup, period: TimePeriod) => DirectionReading } {
  const ctx: DirectionReadingContext = { ...input, stretchMode: hasStretchRoles(input.directions) };
  const groups = new Map<TimePeriod, RouteCardDirectionGroup[]>();
  // CIV-3887 (refactor P4-d): each period's headline is the one the release stamped (CIV-3885) where it has one for this
  // view, as the card reads it (stampedHeadline, CIV-3886), else the direction's own reading. The hour chart's bars read
  // every hour's period through this, so the chart and the card read the same figure.
  const headlineIn: SharedStretchIn = (dirId, period) => {
    if (!groups.has(period)) groups.set(period, input.groupsFor(period));
    const group = groups.get(period)!.find(g => dirIdNum(g.dirId) === dirIdNum(dirId));
    if (!group) return null;
    // A stamped figure wins. A stamped null, or none, reads the direction itself, so a direction with no row in the period
    // still gets its stretch features' figure (CIV-3923) on a release stamped before that fallback existed.
    const stamped = stampedHeadline(group, period, input);
    if (stamped) return stamped;
    // CIV-3923: a direction with no row in the period reads its stretch features' pieces, as the card does (buildRouteCardModel).
    // CIV-3885: only where the card has no row at all; a span row (an irregular route, Drummondville A400) keeps the card's
    // reading, which has no Shared stretch line.
    return directionReading(group, period, ctx).headline
      ?? (group.realTier.length === 0 && group.span.length === 0 && group.idleStretchFeatures
        ? directionReading({ ...group, directionFeatures: group.idleStretchFeatures }, period, ctx).headline : null);
  };
  return { headlineIn, of: (group, period) => directionReading(group, period, { ...ctx, headlineIn }) };
}
