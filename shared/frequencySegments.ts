import type { AgencyLayers, ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { clipBetweenStopIndices, clipLinestring } from './lineClip';
import { metresBetween, metresToLine } from './geoDistance';
import { headwayToTierColor, type ColorVisionMode } from './colors';
import { featurePassesHeadwayFilter } from './routeHeadwayFilter';
import { rowHasNoOwnTrips } from './ownDepartures';
import { filterHeadway } from './routeReadingFields';
import { PERIOD_KEYS } from './config';
import { publicTierIndex } from './publicTierIndex';
import {
  buildSharedStopIndex,
  getPooledPeriod,
  getPooledStop,
  OPPOSITE_STOP_MAX_M,
  oppositeSharedStops,
  pairOppositeStop,
  sharedStretchStopIds,
  type SharedStopIndex,
} from './sharedStops';
import { dirIdNum } from './routeBranchGeometry';
import { decodeStopRuns } from './stopRuns';
import { edgeWaitBit } from './rules/frequency';
import { partFigures } from './partFigure';
import { stopRangeLow } from './stopRange';
import { isRiderMeaningfulGap } from './unevenGap';

/** Identifies one route feature (a single direction/headsign/day shape) for MapLibre filter matching. */
export interface FrequencySegmentRouteKey {
  agencySlug: string;
  routeId: string;
  directionId: number;
  headsign: string | null;
  day: string | null;
}

export interface FrequencySegmentOverlay {
  /** Bright, full-color GeoJSON line features for the qualifying stretch(es) of partial-match routes. */
  segments: GeoJSON.Feature<GeoJSON.LineString, FrequencySegmentProperties>[];
  /** Routes that pass the active frequency filter only because part of their stops qualify --
   *  these get their base line dimmed so the bright overlay reads as "the real qualifying part." */
  partialMatches: FrequencySegmentRouteKey[];
  /** Route features that fail the filter but draw a passing shared stretch (CIV-82). Not partial
   *  matches: they stay out of the base layer; a selected one draws its stretch alone (CIV-6767). */
  sharedStretchRoutes: SharedStretchRouteKey[];
}

export interface SharedStretchRouteKey extends FrequencySegmentRouteKey {
  routeBranch: string | null;
}

/**
 * The route fields on every coloured piece of a line (a frequency segment here, a section in sectionColours), with the
 * route's names and type, so the route counter names and counts a route drawn only by these pieces (#1090). CIV-5212: one
 * source for both.
 */
export interface RoutePieceProperties {
  agencySlug: string;
  routeId: string;
  routeShortName: string | null;
  routeLongName: string | null;
  routeType: number | null;
  routeBranch: string | null;
  /** The line's pattern: a hovered card row matches on it (hoveredLineMatch, CIV-6749). */
  routeVariant: string | null;
  directionId: number;
  headsign: string | null;
  day: string | null;
}

/** A piece's route fields from its line's properties; `routeId` and `directionId` default to the line's own. */
export function routePieceProperties(
  p: Pick<ShapeProperties, 'agencySlug' | 'routeId' | 'routeShortName' | 'routeLongName' | 'directionId' | 'headsign' | 'day'>,
  slug: string,
  routeId: string = p.routeId,
  directionId: number = p.directionId,
): RoutePieceProperties {
  return {
    agencySlug: p.agencySlug ?? slug,
    routeId,
    routeShortName: p.routeShortName ?? null,
    routeLongName: p.routeLongName ?? null,
    routeType: (p as { routeType?: number }).routeType ?? null,
    // CIV-6692: with the branch, a piece matches its route's key wherever the tiles' own line does.
    routeBranch: (p as { routeBranch?: string | null }).routeBranch ?? null,
    routeVariant: (p as { routeVariant?: string | null }).routeVariant ?? null,
    directionId,
    headsign: p.headsign ?? null,
    day: p.day ?? null,
  };
}

interface FrequencySegmentProperties extends RoutePieceProperties {
  color: string;
  routeBranch: string | null;
}

/**
 * Maximal contiguous stop-index ranges (>=2 stops, so there's an actual line to draw) whose
 * headway at every stop in the range is present and <= maxHeadway. A stop with no headway data
 * for the active metric breaks a run -- this only ever claims a stretch qualifies when the data
 * actually supports it (never assumes an unset stop is fine).
 */
export function findQualifyingStopRanges(
  stopOrder: readonly string[],
  headwayAt: (stopId: string) => number | null | undefined,
  maxHeadway: number,
): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let runStart: number | null = null;
  for (let i = 0; i < stopOrder.length; i++) {
    const hw = headwayAt(stopOrder[i]);
    const qualifies = hw != null && hw <= maxHeadway;
    if (qualifies) {
      if (runStart === null) runStart = i;
    } else {
      if (runStart !== null && i - 1 > runStart) ranges.push([runStart, i - 1]);
      runStart = null;
    }
  }
  if (runStart !== null && stopOrder.length - 1 > runStart) ranges.push([runStart, stopOrder.length - 1]);
  return ranges;
}

function stopHeadwayAt(p: ShapeProperties, period: TimePeriod, stopId: string): number | null {
  if (period !== 'all') {
    // Coverage headway measures the largest gap in the service window. It is not
    // the route's scheduled frequency and can be much larger near the first/last
    // trip of a period (for example DART 25/57 are scheduled every 20 minutes at
    // every stop but have large period-coverage gaps). Use the same scheduled
    // per-stop metric that the internal 'all' path uses for segment highlighting.
    // CIV-1959 B2: the piece's reading where the stop takes it (absent = the stop's own value, as before).
    const v = p.piecePeriodHeadways?.[stopId]?.[period as PeriodKey] ?? p.stopPeriodHeadways?.[stopId]?.[period as PeriodKey];
    return v ?? null;
  }
  return p.stopHeadways?.[stopId] ?? null;
}

/**
 * Per-stop values along a line for the partial-segment pass. A drop-off-only stop with no value
 * (CIV-1071: its times are arrivals, not departures) takes the worse of its nearest valued
 * neighbours, as sectionRuns grades it (#879), so it neither breaks a stretch nor cuts a passing
 * line short of its terminal. Any other stop without a value still breaks the run.
 */
function lineStopHeadways(p: ShapeProperties, period: TimePeriod, read: (stopId: string, own: number | null) => number | null): Array<number | null> {
  const stopOrder = p.stopOrder ?? [];
  const values = stopOrder.map(stopId => read(stopId, stopHeadwayAt(p, period, stopId)));
  const dropOffOnly = new Set(p.dropOffOnlyStops ?? []);
  if (dropOffOnly.size === 0) return values;
  return values.map((v, i) => {
    if (v != null || !dropOffOnly.has(stopOrder[i])) return v;
    let prev = i - 1; while (prev >= 0 && values[prev] == null && dropOffOnly.has(stopOrder[prev])) prev--;
    let next = i + 1; while (next < values.length && values[next] == null && dropOffOnly.has(stopOrder[next])) next++;
    const a = prev >= 0 ? values[prev] : null;
    const b = next < values.length ? values[next] : null;
    return a == null ? b : b == null ? a : Math.max(a, b);
  });
}

function featureKey(key: FrequencySegmentRouteKey): string {
  return [key.agencySlug, key.routeId, key.directionId, key.headsign ?? '', key.day ?? ''].join('|');
}

/**
 * Partial-segment rendering is only allowed on a feature that already passes the one frequency
 * rule (shared/routeHeadwayFilter: worst direction decides, identical to the map filter).
 * Otherwise a busy stretch in one direction could pull an excluded route back onto the map.
 */
function routePassesFrequencyFilter(p: ShapeProperties, period: TimePeriod, maxHeadway: number): boolean {
  return featurePassesHeadwayFilter(p, period, maxHeadway);
}

/**
 * One stop of a route feature as the shared frequency rule sees it (CIV-82): the pooled value
 * from shared/sharedStops where it applies to this feature, otherwise the feature's own value,
 * metric by metric. The feature-level sustained flag stands in where no pooled flag applies (the
 * pipeline publishes no per-stop own flag). Judged with featurePassesHeadwayFilter, the same
 * function the map uses for whole routes, never a pooled-only test.
 */
export function sharedStopFilterView(
  index: SharedStopIndex,
  p: ShapeProperties,
  stopId: string,
  /** Fill only what this period's filter reads ('all': the stop headway alone). */
  onlyPeriod?: TimePeriod,
): Record<string, unknown> {
  const pooled = (metric: Parameters<typeof getPooledStop>[3]) => getPooledStop(index, p, stopId, metric);
  const headwayByPeriod: Record<string, number | null> = {};
  const periodCoverageHeadway: Record<string, number | null> = {};
  const headwayByPeriodSustained: Record<string, boolean> = {};
  const periods = onlyPeriod == null ? PERIOD_KEYS : onlyPeriod === 'all' ? [] : [onlyPeriod as PeriodKey];
  if (onlyPeriod === 'all') {
    return {
      tier: p.tier,
      headway: (pooled('headway') as number | undefined) ?? p.stopHeadways?.[stopId] ?? null,
    };
  }
  if (onlyPeriod != null) {
    const pk = onlyPeriod as PeriodKey;
    const pooledPeriod = getPooledPeriod(index, p, stopId, pk);
    const sustained = pooledPeriod.sustained ?? p.headwayByPeriodSustained?.[pk];
    return {
      tier: p.tier,
      headwayByPeriod: { [pk]: pooledPeriod.median ?? p.stopPeriodHeadways?.[stopId]?.[pk] ?? null },
      periodCoverageHeadway: { [pk]: pooledPeriod.coverage ?? p.stopPeriodCoverageHeadways?.[stopId]?.[pk] ?? null },
      headwayByPeriodSustained: sustained != null ? { [pk]: sustained } : {},
    };
  }
  for (const pk of periods) {
    const median = pooled(`median:${pk}`);
    headwayByPeriod[pk] = (median as number | undefined) ?? p.stopPeriodHeadways?.[stopId]?.[pk] ?? null;
    periodCoverageHeadway[pk] = (pooled(`coverage:${pk}`) as number | undefined)
      ?? p.stopPeriodCoverageHeadways?.[stopId]?.[pk] ?? null;
    const sustained = (pooled(`sustained:${pk}`) as boolean | undefined) ?? p.headwayByPeriodSustained?.[pk];
    if (sustained != null) headwayByPeriodSustained[pk] = sustained;
  }
  return {
    tier: p.tier,
    headway: (pooled('headway') as number | undefined) ?? p.stopHeadways?.[stopId] ?? null,
    headwayByPeriod,
    periodCoverageHeadway,
    headwayByPeriodSustained,
  };
}

/**
 * CIV-6917: what the filtered map reads at a stop, from the stop's own filter value.
 * - `colour`: the figure of the part of the line the stop is on (partFigures), as on the unfiltered map. A part with no figure
 *   keeps the stop's own, so its worst stop colours it. So does a part whose figure is slower than the filter: its stops pass, so
 *   it is drawn, never in a colour the filter leaves out (SEPTA 114, weekday midday: 61 on "60 or better").
 * - `drawn`: the value held against the filter. It is the stop's own, except where the stop shows a range: its value is then the
 *   longest wait, which the filter never reads (#1667), so the part's figure stands in (TransLink 640 westbound, weekday AM peak:
 *   every 8, but 18 at 34 of its stops, so "15 or better" hid its busiest part), never better than the stop's own usual wait,
 *   the range's low end (TTC 79 northbound, Saturday evening: the part reads 15, its stops 17–30). A stop whose longest wait meets
 *   the filter still passes, however slow its part. The stop's own value stays where its longest wait is far longer than its usual
 *   one (isRiderMeaningfulGap; NJ Transit 31, weekday PM peak: 10, with one wait of 62), and where a part that starts late or ends
 *   early fails the route at this filter by that wait (CIV-238).
 */
interface StopReader { drawn: (stopId: string, own: number | null) => number | null; colour: (stopId: string, own: number | null) => number | null }

function stopReader(p: ShapeProperties, period: TimePeriod, maxHeadway: number, sameDirection: readonly ShapeProperties[]): StopReader {
  if (period === 'all') return { drawn: (_, own) => own, colour: (_, own) => own };
  const parts = partFigures(p, period);
  const edgeWaitFails = ((p.routeEdgeWaitFailByPeriod?.[period as PeriodKey] ?? 0) >= (edgeWaitBit(maxHeadway) ?? Infinity));
  const reads = (stopId: string) => { const t = parts.readingAt(stopId)?.t; return t === 'reading' || (t === 'tail' && !edgeWaitFails); };
  return {
    drawn: (stopId, own) => {
      const low = own != null && reads(stopId) ? stopRangeLow(sameDirection, stopId, period) : null, figure = low == null ? null : parts.figureAt(stopId);
      return low == null || figure == null || isRiderMeaningfulGap(own!, low) ? own : Math.min(own!, Math.max(figure, low));
    },
    colour: (stopId, own) => {
      const figure = own == null ? null : parts.figureAt(stopId);
      return figure == null || figure > maxHeadway ? own : figure;
    },
  };
}

interface StopPoint { lat: number; lon: number }

type StretchProps = ShapeProperties & { sharedStretches?: Array<{ from: number; to: number }> };

/** A missing or non-numeric direction_id counts as 0 (oppositeSharedStops uses the same rule). */
function directionOf(q: ShapeProperties): number {
  return dirIdNum(q.directionId);
}

/**
 * Everything about one agency's features that does not depend on the filter, built once per
 * features array and reused on every filter change: the pooled index, stop coordinates, features
 * grouped by route + day + direction, opposite-direction candidates and pairings, and each
 * (feature, period, stop)'s filter value.
 */
interface SharedPassContext {
  index: SharedStopIndex;
  coords: Map<string, StopPoint>;
  groups: Map<string, Map<number, StretchProps[]>>;
  /** Each grouped row's own line. */
  lines: WeakMap<object, number[][]>;
  pairCache: Map<string, string | null>;
  candidateCache: Map<string, string[]>;
  byStopCache: Map<string, Map<string, StretchProps[]>>;
  values: WeakMap<object, Map<string, number | null>>;
  viewValues: Map<string, number | null>;
}
const passContexts = new WeakMap<readonly GeoJSON.Feature[], SharedPassContext>();

function sharedPassContext(allFeatures: readonly GeoJSON.Feature[]): SharedPassContext {
  const cached = passContexts.get(allFeatures);
  if (cached) return cached;
  const coords = new Map<string, StopPoint>();
  const groups = new Map<string, Map<number, StretchProps[]>>();
  const lines = new WeakMap<object, number[][]>();
  for (const f of allFeatures) {
    const p = f.properties as any;
    if (f.geometry?.type === 'Point' && p?.stopId != null) {
      const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates;
      coords.set(String(p.stopId), { lat, lon });
    } else if (f.geometry?.type === 'LineString' && p?.stopOrder?.length) {
      const key = `${p.routeId}|${p.day ?? ''}`;
      const byDir = groups.get(key) ?? new Map<number, StretchProps[]>();
      const dir = directionOf(p);
      byDir.set(dir, [...(byDir.get(dir) ?? []), p]);
      groups.set(key, byDir);
      lines.set(p, (f.geometry as GeoJSON.LineString).coordinates);
    }
  }
  const ctx: SharedPassContext = {
    index: buildSharedStopIndex(allFeatures),
    coords,
    groups,
    lines,
    pairCache: new Map(),
    candidateCache: new Map(),
    byStopCache: new Map(),
    values: new WeakMap(),
    viewValues: new Map(),
  };
  passContexts.set(allFeatures, ctx);
  return ctx;
}

/**
 * The shared filter's value at one stop of one feature: routeFilterHeadway (the map's rule:
 * median, coverage and sustained) on the pooled-or-own view. A stop passes a threshold exactly
 * when this is non-null and at most the threshold (featurePassesHeadwayFilter's clause), so the
 * value is memoized per (feature, period, stop) and reused across thresholds.
 */
function stopFilterValue(ctx: SharedPassContext, p: ShapeProperties, stopId: string, period: TimePeriod): number | null {
  let byKey = ctx.values.get(p);
  if (!byKey) { byKey = new Map(); ctx.values.set(p, byKey); }
  const key = `${period}|${stopId}`;
  if (byKey.has(key)) return byKey.get(key)!;
  // The filter's inputs at this stop for this period (pooled where better, else the stop's own);
  // the value is a pure function of them, so each distinct input set is evaluated once, and the
  // view object is only built on a miss.
  let viewKey: string;
  if (period === 'all') {
    const pooled = getPooledStop(ctx.index, p, stopId, 'headway') as number | undefined;
    viewKey = `all|${p.tier}|${pooled ?? p.stopHeadways?.[stopId] ?? null}`;
  } else {
    const pk = period as PeriodKey;
    const pooled = getPooledPeriod(ctx.index, p, stopId, pk);
    viewKey = `${pk}|${p.tier}|${pooled.median ?? p.stopPeriodHeadways?.[stopId]?.[pk] ?? null}`
      + `|${pooled.coverage ?? p.stopPeriodCoverageHeadways?.[stopId]?.[pk] ?? null}`
      + `|${pooled.sustained ?? p.headwayByPeriodSustained?.[pk]}`;
  }
  let value = ctx.viewValues.get(viewKey);
  if (value === undefined) {
    const view = sharedStopFilterView(ctx.index, p, stopId, period);
    value = filterHeadway(view, period);
    ctx.viewValues.set(viewKey, value);
  }
  byKey.set(key, value);
  return value;
}

export interface SharedStretchPassResult {
  feature: GeoJSON.Feature;
  ranges: Array<[number, number]>;
  /** Worst filter value of both directions at each qualifying stop index (tier colour). */
  values: Map<number, number>;
  /** This direction's own filter value at each qualifying stop index (the route card's N). */
  ownValues: Map<number, number>;
  /** The map colour's value at each qualifying stop index: `values`, except a range end whose matched opposite stop is
   *  past the opposite direction's branch split takes its inner neighbour's opposite value (CIV-1565). */
  colourValues: Map<number, number>;
  /** Stop indices after which the patterns pooled at the stop change: a branch split or short turn (CIV-1565). A range
   *  end matched with an opposite shared stretch's end stop counts too (the opposite direction splits there). */
  splitsAfter: Set<number>;
}

/**
 * The one per-stop pass behind the shared-stretch overlay AND the route card's "Shared stretch
 * every N" (CIV-82): a route may show the stretches that themselves pass; it never makes the whole
 * route pass. A stop qualifies when its pooled-or-own value passes the shared filter AND the
 * matching stop of the opposite direction passes too, judged the same way on the best opposite
 * feature there. With maxHeadway Infinity every stop with a value on both sides qualifies (the
 * card's no-filter view). Since #690 a feature's own stop values already count every pattern
 * serving the stop; `sharedStretches` says which stops those are. Features without stretches
 * give nothing, unless they are the single-pattern direction described below.
 *
 * CIV-6813: under a filter, one stop with no opposite stop near enough also qualifies when it passes on its own, the
 * stops on both sides qualify and the opposite direction passes all along the same part, its line there no farther from
 * the stop than an opposite stop may be (farther, it is on another street: a one-way detour). Longer gaps stay.
 *
 * A direction run as ONE pattern (its own stop values already count every trip, e.g. NYCT B
 * "Beach", CTA Green "Harlem-Green") draws along the stops that pair with the branched
 * direction's shared stretches. On that path a stop pairs only with a stop strictly inside a
 * branched stretch (never its end stop), so the 300 m nearest pairing cannot reach one stop past
 * the branch point.
 */
export function sharedStretchStopPass(
  routeFeatures: readonly GeoJSON.Feature[],
  allFeatures: readonly GeoJSON.Feature[],
  period: TimePeriod,
  maxHeadway: number,
  /** partFigures: read each stop as the filtered map does (stopReader); the route card reads the stops' own values. */
  options: { includePassing?: boolean; partFigures?: boolean } = {},
): SharedStretchPassResult[] {
  const out: SharedStretchPassResult[] = [];
  const ctx = sharedPassContext(allFeatures);
  const passes = (v: number | null): v is number => v != null && v <= maxHeadway;
  const hasStretches = (q: StretchProps) => !!q.sharedStretches?.length;
  const readers = new Map<StretchProps, StopReader>();

  for (const f of routeFeatures) {
    if (f.geometry?.type !== 'LineString') continue;
    const p = f.properties as unknown as StretchProps;
    if (!p.stopOrder || !p.stopPositions || p.stopPositions.length !== p.stopOrder.length) continue;
    if (!options.includePassing && featurePassesHeadwayFilter(p, period, maxHeadway)) continue; // passing routes: handled above
    // CIV-6315: a row with no trips of its own in the period isn't drawn there (the filter's own-trips mark), so none of its
    // stretches is drawn either: failing the filter for that reason never turns it into a part-row overlay.
    if (period !== 'all' && rowHasNoOwnTrips(p as Parameters<typeof rowHasNoOwnTrips>[0], period)) continue;
    // #899: with an all-day threshold set, the route's midday cap decides pass or fail for its
    // stretches too (a direction with no midday service fails them all). It never changes the
    // values shown, and with no threshold it does nothing.
    if (period === 'all' && maxHeadway !== Infinity && ((p as { routeMiddayCap?: number }).routeMiddayCap ?? p.worstDirectionMiddayCap ?? 0) > maxHeadway) continue;
    const groupKey = `${p.routeId}|${p.day ?? ''}`;
    const byDir = ctx.groups.get(groupKey);
    if (!byDir) continue;
    const dir = directionOf(p);
    const opposite = [...byDir.entries()].filter(([d]) => d !== dir).flatMap(([, list]) => list);
    if (opposite.length === 0) continue;
    const single = !hasStretches(p);
    if (single && ((byDir.get(dir)?.length ?? 0) !== 1 || !opposite.some(hasStretches))) continue;

    // Candidate opposite stops (cached per group, direction and path).
    const candKey = `${groupKey}|${dir}|${single ? 'single' : 'branch'}`;
    let candidates = ctx.candidateCache.get(candKey);
    if (!candidates) {
      if (single) {
        // Only stops strictly inside a branched stretch: never a stretch's end stop.
        const inner = new Set<string>();
        for (const q of opposite) {
          for (const st of q.sharedStretches ?? []) {
            for (let i = st.from + 1; i < st.to; i++) if (q.stopOrder![i] != null) inner.add(q.stopOrder![i]);
          }
        }
        candidates = [...inner];
      } else {
        candidates = oppositeSharedStops(opposite, p);
      }
      ctx.candidateCache.set(candKey, candidates);
    }
    let byStop = ctx.byStopCache.get(candKey);
    if (!byStop) {
      byStop = new Map();
      for (const q of opposite) for (const s of q.stopOrder ?? []) byStop.set(s, [...(byStop.get(s) ?? []), q]);
      ctx.byStopCache.set(candKey, byStop);
    }

    const reader = (q: StretchProps) => {
      let read = readers.get(q);
      if (!read) readers.set(q, read = stopReader(q, period, maxHeadway, byDir.get(directionOf(q)) ?? [q]));
      return read;
    };
    const drawnValue = (q: StretchProps, stopId: string) => {
      const own = stopFilterValue(ctx, q, stopId, period);
      return options.partFigures ? reader(q).drawn(stopId, own) : own;
    };
    const colourOf = (q: StretchProps, stopId: string, drawn: number) => (options.partFigures ? reader(q).colour(stopId, drawn) ?? drawn : drawn);
    const stretchIndices = single ? null : new Set<number>();
    if (stretchIndices) for (const st of p.sharedStretches!) for (let i = st.from; i <= st.to; i++) stretchIndices.add(i);
    const values = new Map<number, number>();
    const ownValues = new Map<number, number>();
    const pairedAt = new Map<number, { stop: string; best: number }>();
    /** Stops that pass on their own but have no opposite stop near enough. */
    const unpaired: number[] = [];
    /** The opposite direction's best passing value at one of its stops; null when nothing there passes. */
    const oppositeBest = (stopId: string): number | null => {
      let best: number | null = null;
      for (const q of byStop!.get(stopId) ?? []) {
        const v = drawnValue(q, stopId);
        if (!passes(v)) continue;
        const shown = colourOf(q, stopId, v);
        if (best == null || shown < best) best = shown;
      }
      return best;
    };
    const qualifying: boolean[] = p.stopOrder.map((stopId, i) => {
      if (stretchIndices && !stretchIndices.has(i)) return false;
      const own = drawnValue(p, stopId);
      if (!passes(own)) return false;
      // Every direction must pass at the matching stop.
      const pairKey = `${candKey}|${stopId}`;
      let o = ctx.pairCache.get(pairKey);
      if (o === undefined) {
        o = pairOppositeStop(stopId, candidates!, ctx.coords);
        ctx.pairCache.set(pairKey, o);
      }
      if (o == null) { unpaired.push(i); return false; }
      const best = oppositeBest(o);
      if (best == null) return false;
      const shown = colourOf(p, stopId, own);
      values.set(i, Math.max(shown, best));
      ownValues.set(i, shown);
      pairedAt.set(i, { stop: o, best });
      return true;
    });
    // CIV-6813. Two unpaired stops in a row never qualify: each needs the other to qualify already.
    for (const i of maxHeadway === Infinity ? [] : unpaired) {
      if (!qualifying[i - 1] || !qualifying[i + 1]) continue;
      if (!single && !p.sharedStretches!.some(st => st.from < i && i < st.to)) continue;
      const across = oppositePartValue(ctx, opposite, p.stopOrder[i], pairedAt.get(i + 1)!.stop, pairedAt.get(i - 1)!.stop, oppositeBest);
      if (across == null) continue;
      const own = colourOf(p, p.stopOrder[i], drawnValue(p, p.stopOrder[i])!);
      qualifying[i] = true;
      values.set(i, Math.max(own, across));
      ownValues.set(i, own);
    }
    const ranges = findQualifyingStopRanges(p.stopOrder.map((_, i) => String(i)), i => (qualifying[Number(i)] ? 0 : null), 0);
    if (ranges.length === 0) continue;
    const colourValues = new Map(values);
    // CIV-1565: a range end whose matched opposite stop is served by fewer of the opposite direction's pooled patterns than
    // the stop matched with its inner neighbour sits past the opposite split (the nearest opposite stop is on a branch street,
    // e.g. TTC 123 at North Queen / The East Mall). Its colour reads the opposite trunk instead; never better than its own value.
    for (const [from, to] of ranges) {
      for (const [end, inner] of [[from, from + 1], [to, to - 1]] as const) {
        const a = pairedAt.get(end), b = pairedAt.get(inner);
        if (!a || !b || a.stop === b.stop) continue;
        const atEnd = patternsAt(opposite, a.stop), atInner = patternsAt(opposite, b.stop);
        if (atEnd.size < atInner.size && [...atEnd].every(q => atInner.has(q))) {
          colourValues.set(end, Math.max(ownValues.get(end)!, b.best));
        }
      }
    }
    const splitsAfter = single ? new Set<number>() : serviceSplitsAfter(p, byDir.get(dir) ?? [p]);
    // A range end matched with the first or last stop of an opposite shared stretch sits where the opposite direction's
    // patterns split, so it is a split point too (marked just outside the range, where branchSplitPieces reads it).
    const oppositeStretchEnds = new Set<string>();
    for (const q of opposite) for (const st of q.sharedStretches ?? []) {
      if (q.stopOrder?.[st.from] != null) oppositeStretchEnds.add(q.stopOrder[st.from]);
      if (q.stopOrder?.[st.to] != null) oppositeStretchEnds.add(q.stopOrder[st.to]);
    }
    for (const [from, to] of ranges) {
      if (oppositeStretchEnds.has(pairedAt.get(from)!.stop)) splitsAfter.add(from - 1);
      if (oppositeStretchEnds.has(pairedAt.get(to)!.stop)) splitsAfter.add(to);
    }
    out.push({ feature: f, ranges, values, ownValues, colourValues, splitsAfter });
  }
  return out;
}

/**
 * CIV-6813: the slowest value the opposite direction has from stop `from` to stop `to`, along one of its patterns that
 * runs them in that order on one shared stretch (a lone unpooled pattern counts whole, as in oppositeSharedStops) with
 * every stop passing (`bestAt` gives a value) and its line between the two near `stopId`. The best such pattern; null
 * when there is none.
 */
function oppositePartValue(ctx: SharedPassContext, opposite: readonly StretchProps[], stopId: string, from: string, to: string, bestAt: (stopId: string) => number | null): number | null {
  const here = ctx.coords.get(stopId);
  if (!here) return null;
  const pooled = opposite.some(q => q.sharedStretches?.length);
  let found: number | null = null;
  for (const q of opposite) {
    const order = q.stopOrder ?? [];
    const a = order.indexOf(from), b = order.indexOf(to, a);
    if (a < 0 || b < 0 || (pooled && !q.sharedStretches?.some(st => st.from <= a && b <= st.to))) continue;
    const along = order.slice(a, b + 1).map(bestAt);
    if (!along.every((v): v is number => v != null)) continue;
    if (metresToPart(ctx, q, here, a, b) > OPPOSITE_STOP_MAX_M) continue;
    const slowest = Math.max(...along);
    if (found == null || slowest < found) found = slowest;
  }
  return found;
}

/** Metres from a point to a row's line between two of its stops (to the stop itself when they are the same one). */
function metresToPart(ctx: SharedPassContext, q: StretchProps, here: StopPoint, a: number, b: number): number {
  if (a === b) {
    const stop = ctx.coords.get(q.stopOrder![a]);
    return stop ? metresBetween(here, stop) : Infinity;
  }
  const line = ctx.lines.get(q), at = q.stopPositions;
  const part = line && at?.length === q.stopOrder!.length ? clipLinestring(line, at[a], at[b]) : null;
  return part ? metresToLine(here, part) : Infinity;
}

export interface StretchPiece { from: number; to: number; headway: number }

/** The same-direction patterns whose shared stretches pool at a stop (empty off every shared stretch). */
function patternsAt(features: readonly StretchProps[], stopId: string): Set<StretchProps> {
  return new Set(features.filter(q => sharedStretchStopIds(q).has(stopId)));
}

/**
 * CIV-1565: stop indices i of a feature where the patterns pooled at stop i differ from those at stop i + 1: a branch
 * split, a merge or a short turn. Off the feature's own shared stretches no pattern pools, so a stretch's first and last
 * stops are always split points. A feature with no shared stretches has none.
 */
export function serviceSplitsAfter(p: StretchProps, sameDirection: readonly StretchProps[]): Set<number> {
  const out = new Set<number>();
  const order = p.stopOrder ?? [];
  if (!p.sharedStretches?.length) return out;
  const own = sharedStretchStopIds(p);
  const key = (stopId: string) => (own.has(stopId)
    ? sameDirection.map((q, k) => (sharedStretchStopIds(q).has(stopId) ? k : -1)).filter(k => k >= 0).join(',')
    : '');
  let prev = order.length > 0 ? key(order[0]) : '';
  for (let i = 0; i + 1 < order.length; i++) {
    const next = key(order[i + 1]);
    if (next !== prev) out.add(i);
    prev = next;
  }
  return out;
}

/**
 * The pieces a drawn stretch (stops `from` to `to`) is coloured in (CIV-1565, replacing #1093 V0). The colour changes
 * only where the route's branches split or a short turn ends (`splitsAfter`): the stretch is cut at each split inside it,
 * and an end stop that is itself a split stop is a section of its own. Each section takes its worst stop's value, and the
 * piece joining two sections takes the worse of the two. So a slower stop away from any split still colours its whole
 * section (no one-segment stub), and no piece is ever better than the worse of its own two stops. Neighbouring pieces in
 * the same colour are joined. Map periods only: the all-day value keeps one colour per stretch. No published value changes.
 */
export function branchSplitPieces(
  period: TimePeriod,
  from: number,
  to: number,
  valueAt: (i: number) => number | null | undefined,
  splitsAfter: ReadonlySet<number>,
): StretchPiece[] {
  const worst = (a: number, b: number): number | null => {
    let w: number | null = null;
    for (let i = a; i <= b; i++) { const v = valueAt(i); if (v != null && (w == null || v > w)) w = v; }
    return w;
  };
  const whole = worst(from, to);
  if (whole == null) return [];
  if (period === 'all' || to - from < 2) return [{ from, to, headway: whole }];
  const cuts = new Set<number>();
  for (let i = from; i < to; i++) if (splitsAfter.has(i)) cuts.add(i);
  if (splitsAfter.has(from - 1)) cuts.add(from);
  if (splitsAfter.has(to)) cuts.add(to - 1);
  // CIV-1565 attempt 2 (keeps #1093 V0): within the end section, a range end stop a public tier worse than every other
  // stop of that section colours only its own end piece, so one slow end stop (a thinner pattern there, SEPTA 26 at
  // Battersby St) never paints the whole section. Sections of 3 or more stops only.
  const tier = (i: number) => { const v = valueAt(i); return v == null ? null : publicTierIndex(v); };
  const endPeels = (end: number, lo: number, hi: number): boolean => {
    if (hi - lo < 2) return false;
    const t = tier(end);
    if (t == null) return false;
    for (let i = lo; i <= hi; i++) { if (i === end) continue; const o = tier(i); if (o != null && o >= t) return false; }
    return true;
  };
  const sorted = [...cuts].sort((a, b) => a - b);
  const firstEnd = sorted.find(c => c >= from) ?? to;
  const lastStart = (sorted.filter(c => c < to).pop() ?? from - 1) + 1;
  if (endPeels(from, from, firstEnd)) cuts.add(from);
  if (endPeels(to, lastStart, to)) cuts.add(to - 1);
  const sections: Array<{ from: number; to: number; w: number }> = [];
  let s0 = from;
  for (let i = from; i <= to; i++) {
    if (i === to || cuts.has(i)) {
      const w = worst(s0, i);
      sections.push({ from: s0, to: i, w: w ?? whole });
      s0 = i + 1;
    }
  }
  const pieces: StretchPiece[] = [];
  const add = (a: number, b: number, headway: number) => {
    const last = pieces.at(-1);
    if (last && last.to === a && headwayToTierColor(last.headway) === headwayToTierColor(headway)) {
      last.to = b; last.headway = Math.max(last.headway, headway);
    } else pieces.push({ from: a, to: b, headway });
  };
  sections.forEach((sec, k) => {
    if (sec.to > sec.from) add(sec.from, sec.to, sec.w);
    const next = sections[k + 1];
    if (next) add(sec.to, next.from, Math.max(sec.w, next.w));
  });
  return pieces;
}

/** The overlay's per-stop pass for routes that FAIL the active filter (see sharedStretchStopPass). */
export function failingRouteSharedRanges(
  routeFeatures: readonly GeoJSON.Feature[],
  allFeatures: readonly GeoJSON.Feature[],
  period: TimePeriod,
  maxHeadway: number,
): SharedStretchPassResult[] {
  if (maxHeadway === Infinity || !routeFeatures.some(f => (f.properties as any)?.sharedStretches)) return [];
  // CIV-6917: range stops reading their part's figure draw themselves, never the whole main stretch, which can hold a part few of
  // its buses serve (NJ Transit 166, Saturday AM peak: every 12 to where its two lines split, every 20 past it).
  const own = new Map(sharedStretchStopPass(routeFeatures, allFeatures, period, maxHeadway).map(result => [result.feature, result]));
  const drawsWhole = (feature: GeoJSON.Feature) => { const result = own.get(feature); return result != null && wholeMainStretch(result, period, maxHeadway) !== result; };
  return sharedStretchStopPass(routeFeatures, allFeatures, period, maxHeadway, { partFigures: true })
    .map(result => (drawsWhole(result.feature) ? wholeMainStretch(result, period, maxHeadway) : result));
}

/**
 * CIV-6137 (Ryan, 2026-12-16, on Metro Transit 54): a route whose own figure meets the filter but whose first or last wait
 * in the period breaks it (CIV-238) draws its main stretch whole wherever the per-stop pass draws some of it. That wait
 * crosses the period's edge at some stops and not at others, so the line used to stop partway between two stops with the
 * same service. Branches stay hidden, and a route with nothing drawn stays so. Map only: the route card reads
 * sharedStretchStopPass itself, so its figures don't move. The stretch takes the route's own figure as its colour.
 */
function wholeMainStretch(result: SharedStretchPassResult, period: TimePeriod, maxHeadway: number): SharedStretchPassResult {
  const p = result.feature.properties as unknown as StretchProps;
  const bit = edgeWaitBit(maxHeadway);
  if (period === 'all' || bit == null) return result;
  // As the filter reads it (CIV-3685): a looser filter's broken wait fails every tighter one too.
  if ((p.routeEdgeWaitFailByPeriod?.[period as PeriodKey] ?? 0) < bit) return result;
  const figure = filterHeadway(p, period);
  if (figure == null || figure > maxHeadway) return result;
  const onMain = decodeStopRuns(p.trunkStopMask).map(v => v === 1);
  const stops = p.stopOrder!.map((_, i) => i);
  const drawn = new Set(stops.filter(i => result.ranges.some(([from, to]) => i >= from && i <= to)));
  if (onMain.length !== stops.length || !stops.some(i => onMain[i] && drawn.has(i))) return result;
  const colourValues = new Map(result.colourValues);
  for (const i of stops) if (onMain[i]) colourValues.set(i, figure);
  const ranges = findQualifyingStopRanges(stops.map(String), i => (onMain[Number(i)] || drawn.has(Number(i)) ? 0 : null), 0);
  return { ...result, ranges, colourValues };
}

function addFailingRouteSharedStretches(
  slug: string,
  routeFeatures: GeoJSON.Feature[],
  allFeatures: GeoJSON.Feature[],
  period: TimePeriod,
  maxHeadway: number,
  colorMode: ColorVisionMode,
  segments: GeoJSON.Feature<GeoJSON.LineString, FrequencySegmentProperties>[],
): void {
  for (const { feature, ranges, colourValues, splitsAfter } of failingRouteSharedRanges(routeFeatures, allFeatures, period, maxHeadway)) {
    const p = feature.properties as unknown as ShapeProperties;
    for (const [from, to] of ranges) {
      for (const piece of branchSplitPieces(period, from, to, i => colourValues.get(i) ?? maxHeadway, splitsAfter)) {
        const clipped = clipBetweenStopIndices((feature.geometry as GeoJSON.LineString).coordinates, p.stopPositions!, piece.from, piece.to);
        if (!clipped) continue;
        segments.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: clipped },
          properties: {
            // Same tier palette as every route line; the colour changes only at a branch split or short turn (CIV-1565).
            color: headwayToTierColor(piece.headway || maxHeadway, colorMode),
            ...routePieceProperties(p, slug),
          },
        });
      }
    }
  }
}

/**
 * Client-side stand-in for per-segment PMTiles rendering (not possible -- #317: tippecanoe
 * JSON-stringifies stopOrder/stopPositions/stopHeadways into scalar tile properties, unusable in
 * MapLibre filter/paint expressions, and line-gradient needs a GeoJSON source with lineMetrics,
 * not vector tiles). Walks the raw per-agency GeoJSON already held in React state for the map
 * (real, parsed per-stop headway data, unlike the PMTiles copy) and finds routes where the active
 * frequency filter is passing only because of a sub-stretch of stops, not the whole shape.
 *
 * Generalized across periods (including 'all') rather than gated to the period case that was
 * reported. A route must pass the route-level metric first; this overlay only explains uneven
 * stop-level coverage within a route that already qualifies in both directions.
 */
export function computeFrequencySegmentOverlay(
  layers: AgencyLayers,
  period: TimePeriod,
  maxHeadway: number,
  colorMode: ColorVisionMode = 'default',
  /** Unfiltered agency layers: stop coordinates, the carrier's sharedStops and the opposite
   *  direction for the CIV-82 shared-stretch pass. Defaults to `layers`. */
  allLayers: AgencyLayers = layers,
): FrequencySegmentOverlay {
  const segments: GeoJSON.Feature<GeoJSON.LineString, FrequencySegmentProperties>[] = [];
  const partialMatches: FrequencySegmentRouteKey[] = [];
  const sharedStretchRoutes: SharedStretchRouteKey[] = [];
  if (maxHeadway === Infinity) return { segments, partialMatches, sharedStretchRoutes };

  const partialKeys = new Map<string, FrequencySegmentRouteKey>();
  const rowKey = (p: ShapeProperties, slug: string): FrequencySegmentRouteKey => ({
    agencySlug: p.agencySlug ?? slug,
    routeId: p.routeId,
    directionId: p.directionId,
    headsign: p.headsign ?? null,
    day: p.day ?? null,
  });
  const markPartial = (p: ShapeProperties, slug: string) => {
    const key = rowKey(p, slug);
    partialKeys.set(featureKey(key), key);
  };
  // Rows that qualify whole. The map dims a partial row's base line by route, direction and headsign, so another row with the
  // same three is dimmed with it and needs its own bright line (Hamilton 34 to Downtown, weekday AM peak: two starting points).
  const wholeRows: Array<{ key: FrequencySegmentRouteKey; draw: () => void }> = [];

  for (const [slug, fc] of Object.entries(layers)) {
    const groups = new Map<string, GeoJSON.Feature[]>();
    for (const feature of fc.features) {
      if (feature.geometry.type !== 'LineString') continue;
      const p = feature.properties as unknown as ShapeProperties;
      if (!p.stopOrder || !p.stopPositions || p.stopOrder.length < 2 || p.stopPositions.length !== p.stopOrder.length) continue;
      const key = [slug, p.routeId, (p as any).routeBranch ?? '', p.directionId, p.day ?? ''].join('|');
      groups.set(key, [...(groups.get(key) ?? []), feature]);
    }

    for (const f of fc.features) {
      if (f.geometry.type !== 'LineString') continue;
      const p = f.properties as unknown as ShapeProperties;
      if (!routePassesFrequencyFilter(p, period, maxHeadway)) continue;
      const stopOrder = p.stopOrder;
      const stopPositions = p.stopPositions;
      if (!stopOrder || !stopPositions || stopOrder.length < 2 || stopPositions.length !== stopOrder.length) continue;

      const sameDirection = sharedPassContext((allLayers[slug] ?? fc).features).groups.get(`${p.routeId}|${p.day ?? ''}`)?.get(directionOf(p)) ?? [];
      const read = stopReader(p, period, maxHeadway, sameDirection.length ? sameDirection : [p]);
      const lineValues = lineStopHeadways(p, period, read.drawn);
      const rangesOf = (values: Array<number | null>) => findQualifyingStopRanges(stopOrder.map((_, i) => String(i)), i => values[Number(i)], maxHeadway);
      // No on-shape stop data supports a qualifying stretch: leave the line as is, don't guess. Asked of the stops' own values, so
      // a few range stops reading their part's figure never cut a line that was drawn whole (TransLink 320, Sunday evening).
      if (rangesOf(lineStopHeadways(p, period, (_, own) => own)).length === 0) continue;
      const ranges = rangesOf(lineValues);
      const fullyQualifies = ranges.length === 1 && ranges[0][0] === 0 && ranges[0][1] === stopOrder.length - 1;
      const coords = f.geometry.coordinates;
      const colours = lineStopHeadways(p, period, read.colour);
      // CIV-1565: the colour changes only where this direction's pooled patterns change (a branch split or short turn).
      const splitsAfter = serviceSplitsAfter(p as StretchProps, sameDirection.length ? sameDirection : [p as StretchProps]);
      const draw = () => {
        for (const [from, to] of ranges) {
          for (const piece of branchSplitPieces(period, from, to, i => colours[i], splitsAfter)) {
            const clipped = clipBetweenStopIndices(coords, stopPositions, piece.from, piece.to);
            if (!clipped) continue;
            segments.push({
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: clipped },
              properties: {
                color: headwayToTierColor(piece.headway, colorMode),
                ...routePieceProperties(p, slug),
              },
            });
          }
        }
      };
      // The whole line qualifies, so its base line is right, unless a row of the same name below is partial (wholeRows).
      if (fullyQualifies) { wholeRows.push({ key: rowKey(p, slug), draw }); continue; }
      draw();
      markPartial(p, slug);
    }
  }

  for (const { key, draw } of wholeRows) if (partialKeys.has(featureKey(key))) draw();

  // CIV-82: failing routes may draw only their passing shared stretches. They are deliberately
  // not partial matches: the route's own line stays filtered out and it still counts as failing.
  const sharedStretchStart = segments.length;
  for (const [slug, fc] of Object.entries(layers)) {
    addFailingRouteSharedStretches(slug, fc.features, (allLayers[slug] ?? fc).features, period, maxHeadway, colorMode, segments);
  }
  const sharedStretchKeys = new Map<string, SharedStretchRouteKey>();
  for (const { properties: sp } of segments.slice(sharedStretchStart)) {
    const key: SharedStretchRouteKey = {
      agencySlug: sp.agencySlug,
      routeId: sp.routeId,
      routeBranch: sp.routeBranch,
      directionId: sp.directionId,
      headsign: sp.headsign,
      day: sp.day,
    };
    sharedStretchKeys.set(`${featureKey(key)}|${key.routeBranch ?? ''}`, key);
  }
  sharedStretchRoutes.push(...sharedStretchKeys.values());

  partialMatches.push(...partialKeys.values());
  return { segments, partialMatches, sharedStretchRoutes };
}

// CIV-4261: the map-filter helpers (selected route, partial matches, card-irregular lines) live in frequencySegmentFilters.ts,
// imported from there (CIV-6438: re-exporting them here put the route card's own model in a loop with the map's segments).
