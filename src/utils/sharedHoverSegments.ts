import type { ShapeProperties, HoveredBranch, DayType } from '../hooks/useIntervalStats';
import type { AgencyLayers } from '../hooks/useAgencyData';
import { clipLinestring } from '../../shared/lineClip';
import { projectOntoSegment } from '../../shared/geoDistance';
import { headwayToTierColor, type ColorVisionMode } from '../../shared/colors';

/** How far apart two branches' lines can be drawn on one street (each side of a wide road, or a hand-drawn shape). */
const SAME_STREET_M = 50;

type Branch = { coords: number[][]; p: ShapeProperties & { stopOrder: string[]; stopPositions: number[] } };

/** True when `other` runs from stop `from` to stop `to` along the same street as this piece of line. */
function runsAlong(piece: number[][], other: Branch, from: string, to: string): boolean {
  const a = other.p.stopOrder.indexOf(from), b = other.p.stopOrder.indexOf(to);
  if (a < 0 || b <= a) return false;
  const line = clipLinestring(other.coords, other.p.stopPositions[a], other.p.stopPositions[b]);
  if (!line) return false;
  // Its quarter points: near the ends the two always meet at the stops.
  return [1, 2, 3].every(quarter => {
    const point = clipLinestring(piece, 0, quarter / 4)?.at(-1);
    if (!point) return false;
    const at = { lat: point[1], lon: point[0] };
    return line.some((c, i) => i > 0 && projectOntoSegment(at, line[i - 1], c).offM <= SAME_STREET_M);
  });
}

/**
 * Build clipped GeoJSON for the shared section of a hovered multi-branch direction. CIV-6814: a branch's line is lit only
 * from shared stop to shared stop, and only where every branch the row names runs the same street between the two, so a
 * street only some of them use (TTC 123's West Mall loop, and Shorncliffe, which 123F leaves) stays unlit. Where no street
 * has them all, as with three branches that meet in pairs, the streets the most of them run are lit.
 */
export function buildSharedHoverSegments(
  layers: AgencyLayers | undefined,
  selectedRoute: string | null,
  hoveredBranch: HoveredBranch | null,
  day: DayType,
  colorMode: ColorVisionMode = 'default',
): GeoJSON.Feature<GeoJSON.LineString>[] {
  if (!layers || !selectedRoute || !hoveredBranch?.isCore || (hoveredBranch.sharedStopIds?.length ?? 0) < 2) {
    return [];
  }

  const separator = selectedRoute.indexOf('::');
  if (separator < 0) return [];
  const agencySlug = selectedRoute.slice(0, separator);
  const routeId = selectedRoute.slice(separator + 2);
  const headsigns = new Set(hoveredBranch.headsigns ?? []);
  if (headsigns.size === 0) return [];
  const sharedStops = new Set(hoveredBranch.sharedStopIds);
  const branches: Branch[] = [];
  for (const feature of layers[agencySlug]?.features ?? []) {
    if (feature.geometry.type !== 'LineString') continue;
    const p = feature.properties as unknown as ShapeProperties;
    if (String(p.routeId) !== routeId || Number(p.directionId) !== Number(hoveredBranch.directionId)) continue;
    if (p.day !== undefined && p.day !== day) continue;
    if (!p.stopOrder || !p.stopPositions || p.stopPositions.length !== p.stopOrder.length) continue;
    branches.push({ coords: feature.geometry.coordinates, p: p as Branch['p'] });
  }

  const named = branches.filter(b => b.p.headsign && headsigns.has(b.p.headsign));
  // One branch can have several lines (its short trips), so a street counts once per headsign.
  const headsignCount = (list: readonly Branch[]) => new Set(list.map(b => b.p.headsign)).size;

  /** The pieces of each named branch's line whose street is shared enough, by the branches that run it (itself included). */
  const litPieces = (enough: (runners: readonly Branch[]) => boolean): GeoJSON.Feature<GeoJSON.LineString>[] => named.flatMap(branch => {
    const { coords, p } = branch;
    const sharedOn = (i: number): boolean => {
      const from = p.stopOrder[i], to = p.stopOrder[i + 1];
      if (to === undefined || !sharedStops.has(from) || !sharedStops.has(to)) return false;
      const piece = clipLinestring(coords, p.stopPositions[i], p.stopPositions[i + 1]);
      return !piece || enough(branches.filter(b => b === branch || runsAlong(piece, b, from, to)));
    };
    const pieces: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    for (let from = 0; from < p.stopOrder.length - 1; from++) {
      if (!sharedOn(from)) continue;
      let to = from + 1;
      while (sharedOn(to)) to++;
      const coordinates = clipLinestring(coords, p.stopPositions[from], p.stopPositions[to]);
      if (coordinates) {
        pieces.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates },
          properties: {
            color: headwayToTierColor(hoveredBranch.sharedHeadway, colorMode),
            agencySlug,
            routeId,
            directionId: hoveredBranch.directionId,
            headsign: p.headsign,
            day: p.day ?? day,
          },
        });
      }
      from = to - 1;
    }
    return pieces;
  });

  const isNamed = (b: Branch) => named.includes(b);
  for (let least = headsignCount(named); least >= 2; least--) {
    const pieces = litPieces(runners => headsignCount(runners.filter(isNamed)) >= least);
    if (pieces.length > 0) return pieces;
  }
  // No two of the named branches share a street: the row's figure is of one branch's lines, or of one with an unnamed branch.
  const pieces = litPieces(runners => runners.length >= 2);
  // Atlas-Internal#2053: a main stretch only one line runs whole (TransLink 503) has no other branch to compare with.
  return pieces.length > 0 ? pieces : litPieces(() => true);
}
