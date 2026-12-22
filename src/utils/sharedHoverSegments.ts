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
 * from shared stop to shared stop, and only where another branch runs the same street between the two, so a street one
 * branch has to itself (TTC 123's West Mall loop) stays unlit.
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

  const litWhere = (runsShared: (branch: Branch, i: number) => boolean) => {
    const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    for (const branch of branches) {
      const { coords, p } = branch;
      if (!p.headsign || !headsigns.has(p.headsign)) continue;
      const sharedOn = (i: number): boolean => i + 1 < p.stopOrder.length
        && sharedStops.has(p.stopOrder[i]) && sharedStops.has(p.stopOrder[i + 1]) && runsShared(branch, i);
      for (let from = 0; from < p.stopOrder.length - 1; from++) {
        if (!sharedOn(from)) continue;
        let to = from + 1;
        while (sharedOn(to)) to++;
        const coordinates = clipLinestring(coords, p.stopPositions[from], p.stopPositions[to]);
        if (coordinates) {
          features.push({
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
    }
    return features;
  };
  const lit = litWhere(({ coords, p }, i) => {
    const piece = clipLinestring(coords, p.stopPositions[i], p.stopPositions[i + 1]);
    const others = branches.filter(b => b.p !== p);
    return !piece || others.length === 0 || others.some(other => runsAlong(piece, other, p.stopOrder[i], p.stopOrder[i + 1]));
  });
  // Atlas-Internal#2053: a main stretch only one line runs whole (TransLink 503) has no other branch to compare with.
  return lit.length ? lit : litWhere(() => true);
}
