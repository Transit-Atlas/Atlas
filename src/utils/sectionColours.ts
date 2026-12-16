import type { ShapeProperties } from '../hooks/useIntervalStats';
import type { AgencyLayers } from '../hooks/useAgencyData';
import { pairOppositeStop } from '../../shared/sharedStops';
import { clipLinestring } from '../../shared/lineClip';
import { getTierColor, headwayToTierColor, tierOfHeadway, type ColorVisionMode } from '../../shared/colors';
import { decodeStopRuns } from '../../shared/stopRuns';
import type { PeriodKey } from '../../shared/config';
import { routeCardDisplayHeadway } from '../../shared/effectiveHeadway';
import { routeFilterColourHeadway } from '../../shared/routeHeadwayFilter';
import { routePieceProperties, type RoutePieceProperties } from '../../shared/frequencySegments';

/**
 * Route lines coloured section by section (CIV-152, beta only: FEATURES.segmentColours).
 *
 * Each route line keeps its base colour, the route's own tier. Over it, every stretch whose
 * own grade differs from that tier is drawn in the colour its grade earns, so a trunk every 10
 * shared by branches every 20 reads green where they run together and orange on each branch's
 * own stretch (Ryan, 2026-10-14). The grade is the pipeline's `stopTiers`: each drawn stop's
 * every-gap tier on its pooled list, the same method as the route tier, so a section is never
 * shown better than its own gaps allow (IndyGo Red reads every 10 with tier 15 and draws
 * nothing extra). A stop with no grade inside the line takes the worse of its graded
 * neighbours; a run of such stops at either end of the line is limited service and takes the
 * infrequent colour. The section is judged by the slower direction (#821): the matching stop of
 * the opposite direction (shared/sharedStops pairOppositeStop, the pairing the frequency overlay
 * uses) contributes its best grade and the section takes the worse of the two. Sections run from
 * half way before their first stop to half way after their last, so a colour changes between
 * two stops, not on one. A period view (CIV-321 S3) reads each stop's value for that period over
 * every trip of the direction that serves it (stretchStopPeriodValues, the same rules as a whole
 * route), and the line's own tier is its direction's filter value in the period.
 */

/**
 * CIV-321 S4: a row with a display-only full line (fullLine, fullStopOrder, fullStopPositions) draws its
 * sections along it: the same properties with the full stops in place of its own. Null without one.
 */
export function fullLineProps<P extends ShapeProperties>(p: P): P | null {
  const order = p.fullStopOrder, positions = p.fullStopPositions;
  if (!p.fullLine || p.fullLine.length < 2 || !order || !positions || order.length !== positions.length || order.length < 2) return null;
  return { ...p, stopOrder: order, stopPositions: positions };
}

export { tierOfHeadway };

/**
 * CIV-321 S3: a line's properties as the section colours read them in one period: each stop's grade
 * and headway from stretchStopPeriodValues, and the line's tier from its direction's filter value. Null
 * when the line has no per-stop period values or no value in the period (it keeps one colour).
 */
/**
 * CIV-2994 (#1847; replaces #1839's faster-only rule): where a direction is one piece (pieceReadings: its trunk and no branch,
 * so the same trips run its whole length), every stop with a value colours as the piece's reading, faster or slower, so the
 * stretch is one colour. Each stop reads its own clock, so a period whose service changes partway paints stops differently
 * though the same buses serve them (CapMetro 801 weekday evening: the last 8 northbound stops read 15 against the route's 20;
 * METRO 26's first stops read two tiers slower). Map colours only: the stop card and published values keep their own.
 */
export function periodSectionProps<P extends ShapeProperties>(p: P, period: PeriodKey, ownStopOrder: readonly string[] | undefined = p.stopOrder): P | null {
  const stops = p.stopOrder ?? [];
  // (A row with a full line has had stopOrder replaced by fullStopOrder already: fullLineProps.)
  const values = decodeStopRuns(p.stretchStopPeriodValues?.[period]);
  const lineValue = p.directionFilterHeadwayByPeriod?.[period];
  if (stops.length === 0 || values.length !== stops.length || typeof lineValue !== 'number') return null;
  // #1503: a section follows the route's rules (CIV-321 decision 1), so where the route has no regular service in the
  // period (no filter value: the card reads "Irregular") no section is coloured as regular
  // (GO Barrie at PM peak: southbound has only stray trips, yet Union–Aurora read every 51-56 northbound).
  const routeValues = p.routeFilterHeadwayByPeriod;
  if (routeValues && typeof routeValues[period] !== 'number') return null;
  const stopTiers: Record<string, string> = {};
  const stopHeadways: Record<string, number> = {};
  // CIV-1350: an overnight stop inside the line with no value has no night service the night rule
  // passes (CIV-1349: e.g. its first night bus is after 3:00 with nothing before it), so it reads
  // infrequent rather than the worse of its neighbours, which can be better than its own service.
  // Ends, the terminal and drop-off-only stops keep sectionRuns' rules.
  const first = values.findIndex(v => v != null);
  const last = values.findLastIndex(v => v != null);
  const dropOffOnly = new Set(p.dropOffOnlyStops ?? []);
  // CIV-2994: a direction that is one piece (the pipeline's pieceReadings: a trunk and no branch) colours every stop as the piece's reading.
  // Read per period: a direction whose other pieces run no trip in this period is one piece in it (OC Transpo 60 midday: its branch runs
  // only at other times, so the whole-day piece count of 2 left 2 stops infrequent beside 29 at the piece's every 30).
  const active = (p.pieceReadings?.pieces ?? []).filter(pc => pc.periods?.[period] != null);
  const piece = active.length === 1 ? active[0].periods?.[period] : undefined;
  // CIV-2994 B (Ryan, 2026-11-27, "1": "Yes, one colour, the card's figure; if the card has no figure, each stop keeps its own"): a
  // one-piece direction whose piece has no reading in the period ("limited") is coloured with the card's figure for the row
  // (routeCardDisplayHeadway, the number the route card shows); with none, each stop keeps its own value. BC Transit Nanaimo 40
  // toward Downtown, weekday PM peak: the card says every 15, and the first 17 stops no longer read 30 over a one-minute gap.
  // CIV-6022 (#1861): a one-piece direction whose steady service starts or stops partway through the period (a `tail` reading) is
  // never drawn slower than the line under it, whose figure is the filter's (baseLine): Spokane 1 eastbound, weekday AM peak, was
  // amber at its full-window 18 over a green line and card. A wait the filter counts is in that figure, so it still shows (Spokane
  // 28, no bus before 6:42 AM, stays at 60); a direction faster than its line keeps its own colour.
  const baseLine = routeFilterColourHeadway(p, period) ?? lineValue;
  const pieceValue = !piece ? null : piece.t === 'tail' ? Math.min(piece.v, baseLine) : piece.t !== 'limited' ? piece.v : routeCardDisplayHeadway(p, period);
  // CIV-3255 (#1847, Ryan, 2026-11-28, "1": "Yes, each part is one colour, from its own figure"): a direction with more than one piece
  // running in the period (a trunk and branches) colours each part as one: a trunk stop (trunkStopMask) as the trunk's reading, a stop
  // of the row's own branch (the piece whose stops this row carries) as that branch's. A part with no reading in the period, or a stop
  // in neither, keeps its own value. Spokane 20 weekday midday toward SFCC: Government Way read 15 and 16 stop by stop; it reads the
  // trunk's 16. The mask follows the row's own stops (`ownStopOrder`), so a row drawn along its full line (fullLineProps) matches
  // trunk stops by id, not by place in the line.
  const multi = active.length > 1;
  const trunkMask = multi ? decodeStopRuns(p.trunkStopMask) : [];
  const trunkStops = new Set(multi ? (ownStopOrder ?? []).filter((_, i) => trunkMask[i] === 1) : []);
  const trunk = multi ? active.find(pc => pc.kind === 'trunk') : undefined;
  const ownBranch = multi ? active.find(pc => pc.kind === 'branch' && pc.stops?.length) : undefined;
  const partValue = (stopId: string): number | null => {
    if (!multi) return null;
    const part = trunkStops.has(stopId) ? trunk : ownBranch?.stops?.includes(stopId) ? ownBranch : undefined;
    const reading = part?.periods?.[period];
    return reading && reading.t !== 'limited' ? reading.v : null;
  };
  stops.forEach((stopId, i) => {
    const v = values[i];
    if (v == null) {
      if (period === 'overnight' && i > first && i < last && !dropOffOnly.has(stopId)) stopTiers[stopId] = 'infrequent';
      return;
    }
    const shown = pieceValue ?? partValue(stopId) ?? v;
    stopHeadways[stopId] = shown;
    stopTiers[stopId] = tierOfHeadway(shown)!;
  });
  // #2201 (CIV-4247): sections skip runs in the tier the base line is drawn in, read with the base line's own colour
  // expression (routeFilterColourHeadway), so with the main-line look (TRUNK_FILTER_ENABLED: the base line reads the trunk)
  // a slower branch is drawn in its own colour, as CIV-1822 intends. No colour (no qualifying service): the direction's value (baseLine).
  return { ...p, stopTiers, stopHeadways, tier: tierOfHeadway(baseLine)! };
}

export interface SectionColourProperties extends RoutePieceProperties {
  color: string;
  tier: string;
  /** The worst stop headway on the section; null where no stop has one. */
  headway: number | null;
}

export interface SectionRun {
  from: number;
  to: number;
  tier: string;
  headway: number | null;
}

/**
 * Tier order, best first: numeric tiers by value (rail's 5 and 8 included, which HEADWAY_TIERS
 * does not list, so a streetcar's 8 ranked as the worst tier), then infrequent, then span.
 */
export const rank = (tier: string | null | undefined): number => {
  if (tier == null) return -1;
  if (tier === 'span') return Number.MAX_SAFE_INTEGER;
  const n = Number(tier);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER - 1;
};
/** A section's colour: numeric tiers by value (8 and 5 take the frequent colour), the rest by name. */
const tierColour = (tier: string, mode: ColorVisionMode): string => {
  const n = Number(tier);
  return Number.isFinite(n) ? headwayToTierColor(n, mode) : getTierColor(tier, mode);
};
const worse = (a: string, b: string): string => (rank(a) >= rank(b) ? a : b);

/**
 * The sections of one line whose grade differs from `routeTier`, from its per-stop tiers (null:
 * no grade) and headways. Interior nulls take the worse neighbour; a null run at an end is
 * limited (infrequent).
 */
export function sectionRuns(stopTiers: ReadonlyArray<string | null>, routeTier: string, headways: ReadonlyArray<number | null> = [], dropOffOnly: ReadonlyArray<boolean> = []): SectionRun[] {
  const n = stopTiers.length;
  const valued = stopTiers.map(t => t != null);
  const firstValued = valued.indexOf(true);
  const lastValued = valued.lastIndexOf(true);
  if (firstValued < 0) return [];
  const tiers: Array<string | null> = stopTiers.map((t, i) => {
    if (t != null) return t;
    // A drop-off-only stop (#879: the layover a line starts from, a drop-off platform, the
    // terminal) is never graded and takes its neighbour's grade at either end, however many
    // in a row. A stop with no grade for any other reason keeps the old rule.
    if (dropOffOnly[i]) return null;
    // A single valueless last stop is the terminal, not a tail (its departures are arrivals).
    const outer = i < firstValued || (i > lastValued && lastValued < n - 2);
    return outer ? 'infrequent' : null;
  });
  for (let i = 0; i < n; i++) {
    if (tiers[i] != null) continue;
    let prev = i - 1; while (prev >= 0 && tiers[prev] == null) prev--;
    let next = i + 1; while (next < n && tiers[next] == null) next++;
    const a = prev >= 0 ? tiers[prev] : null;
    const b = next < n ? tiers[next] : null;
    tiers[i] = a == null ? b : b == null ? a : worse(a, b);
  }
  const runs: SectionRun[] = [];
  for (let i = 0; i < n; i++) {
    const tier = tiers[i]!;
    // A drop-off-only stop's own value is its arrivals, not a wait anyone boards for (#879, CIV-224).
    const hw = dropOffOnly[i] ? null : headways[i] ?? null;
    const last = runs[runs.length - 1];
    if (last && last.tier === tier && last.to === i - 1) {
      last.to = i;
      if (hw != null) last.headway = Math.max(last.headway ?? 0, hw);
    } else {
      runs.push({ from: i, to: i, tier, headway: hw });
    }
  }
  return runs.filter(run => run.tier !== routeTier);
}

/** Start and end of a run as fractions of the line: half way to the neighbouring stops, the terminals at the stop itself. */
export function runExtent(stopPositions: readonly number[], from: number, to: number): [number, number] {
  const start = from > 0 ? (stopPositions[from] + stopPositions[from - 1]) / 2 : stopPositions[from];
  const end = to < stopPositions.length - 1 ? (stopPositions[to] + stopPositions[to + 1]) / 2 : stopPositions[to];
  return [start, end];
}

type Props = ShapeProperties & { agencySlug?: string };

function directionOf(p: Props): number {
  const n = Number(p.directionId);
  return p.directionId == null || !Number.isFinite(n) ? 0 : n;
}

interface Group { byDir: Map<number, Props[]>; candidates: Map<number, string[]>; byStop: Map<number, Map<string, Props[]>> }

/**
 * The per-stop section grade of one line: its own stop tier, or the worse of it and the best
 * opposite-direction grade at the matching stop (#821). Null where the stop has no grade.
 * Exported for tests.
 */
export function sectionTiers(
  p: Props,
  opposite: readonly Props[],
  coords: ReadonlyMap<string, { lat: number; lon: number }>,
  cache?: { candidates?: string[]; byStop?: Map<string, Props[]> },
): Array<string | null> {
  const stopOrder = p.stopOrder ?? [];
  const own = p.stopTiers ?? {};
  let candidates = cache?.candidates;
  if (!candidates) {
    const set = new Set<string>();
    for (const q of opposite) for (const s of q.stopOrder ?? []) set.add(s);
    candidates = [...set];
    if (cache) cache.candidates = candidates;
  }
  let byStop = cache?.byStop;
  if (!byStop) {
    byStop = new Map();
    for (const q of opposite) for (const s of q.stopOrder ?? []) byStop.set(s, [...(byStop.get(s) ?? []), q]);
    if (cache) cache.byStop = byStop;
  }
  return stopOrder.map(stopId => {
    const mine = own[stopId] ?? null;
    if (mine == null || candidates!.length === 0) return mine;
    const o = pairOppositeStop(stopId, candidates!, coords);
    if (o == null) return mine;
    let best: string | null = null;
    for (const q of byStop!.get(o) ?? []) {
      const t = q.stopTiers?.[o];
      if (t != null && (best == null || rank(t) < rank(best))) best = t;
    }
    return best == null ? mine : worse(mine, best);
  });
}

export function buildSectionColourFeatures(
  layers: Record<string, GeoJSON.FeatureCollection> | AgencyLayers | undefined,
  day: string | null,
  colorMode: ColorVisionMode = 'default',
  /** Keep only lines this accepts (the selected route is built from the unfiltered layers). */
  accept?: (p: { agencySlug: string; routeId: string; day: string | null }) => boolean,
  /** CIV-321 S3: colour by this period's per-stop values (periodSectionProps); undefined = all day. */
  period?: PeriodKey,
): GeoJSON.Feature<GeoJSON.LineString, SectionColourProperties>[] {
  const out: GeoJSON.Feature<GeoJSON.LineString, SectionColourProperties>[] = [];
  if (!layers) return out;
  for (const [slug, collection] of Object.entries(layers)) {
    const coords = new Map<string, { lat: number; lon: number }>();
    const groups = new Map<string, Group>();
    // full: the row draws along its display-only full line (CIV-321 S4), whose parts outside the base
    // line must be drawn even where they match the route's tier, so every section is emitted.
    const lines: Array<{ feature: GeoJSON.Feature; p: Props; full: boolean }> = [];
    for (const feature of collection.features) {
      const raw = feature.properties as Props | null;
      if (!raw) continue;
      const isLine = feature.geometry.type === 'LineString' && raw.stopId == null;
      const full = isLine ? fullLineProps(raw) : null;
      const base = full ?? raw;
      const p = period && isLine ? periodSectionProps(base, period, raw.stopOrder) : base;
      if (!p) continue;
      if (feature.geometry.type === 'Point' && p.stopId != null) {
        const [lon, lat] = feature.geometry.coordinates;
        coords.set(String(p.stopId), { lat, lon });
        continue;
      }
      if (feature.geometry.type !== 'LineString' || p.stopId != null) continue;
      if (day != null && p.day != null && p.day !== day) continue;
      // A span route (no all-day service, drawn limited) has no sections: its stops carry no grade
      // worth colouring against a tier it does not have.
      if (!p.stopOrder?.length || !p.stopPositions || p.stopPositions.length !== p.stopOrder.length || p.tier == null || p.tier === 'span' || !p.stopTiers) continue;
      if (accept && !accept({ agencySlug: p.agencySlug ?? slug, routeId: String(p.routeId), day: p.day ?? null })) continue;
      const key = `${p.routeId}|${p.day ?? ''}`;
      const group = groups.get(key) ?? { byDir: new Map(), candidates: new Map(), byStop: new Map() };
      const dir = directionOf(p);
      group.byDir.set(dir, [...(group.byDir.get(dir) ?? []), p]);
      groups.set(key, group);
      lines.push({ feature: full ? { ...feature, geometry: { type: 'LineString', coordinates: full.fullLine! } } : feature, p, full: full != null });
    }
    for (const { feature, p, full } of lines) {
      const group = groups.get(`${p.routeId}|${p.day ?? ''}`)!;
      const dir = directionOf(p);
      const opposite = [...group.byDir.entries()].filter(([d]) => d !== dir).flatMap(([, list]) => list);
      const cache = { candidates: group.candidates.get(dir), byStop: group.byStop.get(dir) };
      const tiers = sectionTiers(p, opposite, coords, cache);
      if (cache.candidates) group.candidates.set(dir, cache.candidates);
      if (cache.byStop) group.byStop.set(dir, cache.byStop);
      const headways = (p.stopOrder ?? []).map(stopId => p.stopHeadways?.[stopId] ?? null);
      const dropOffOnly = new Set(p.dropOffOnlyStops ?? []);
      for (const run of sectionRuns(tiers, full ? '' : p.tier!, headways, (p.stopOrder ?? []).map(stopId => dropOffOnly.has(stopId)))) {
        const [start, end] = runExtent(p.stopPositions!, run.from, run.to);
        const clipped = clipLinestring((feature.geometry as GeoJSON.LineString).coordinates, start, end);
        if (!clipped || clipped.length < 2) continue;
        out.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: clipped },
          properties: {
            color: tierColour(run.tier, colorMode),
            tier: run.tier,
            headway: run.headway,
            ...routePieceProperties(p, slug, String(p.routeId), dir),
          },
        });
      }
    }
  }
  return out;
}
