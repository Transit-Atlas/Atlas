import { signedDirections } from './signDirection';

/** Bearing in degrees (0 = north, 90 = east) from point A to B. */
export function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

/** Primary-cardinal label for a service direction. */
export function cardinalBoundLabel(bearing: number): string {
  const b = ((bearing % 360) + 360) % 360;
  if (b >= 315 || b < 45) return 'Northbound';
  if (b >= 45 && b < 135) return 'Eastbound';
  if (b >= 135 && b < 225) return 'Southbound';
  return 'Westbound';
}

type LonLat = [number, number];

/** A shape's points; none for anything but a single line. */
export function lineCoords(geometry: GeoJSON.Geometry | null | undefined): LonLat[] {
  if (!geometry || geometry.type !== 'LineString') return [];
  return geometry.coordinates as LonLat[];
}

/**
 * CIV-5438 (Atlas-Internal#1623; accuracy first): the mean of points, each weighted by its pattern's trips (departuresInDay), so a
 * branch with a few trips doesn't pull a direction's end as far as its main pattern: GO Lakeshore West read "Southbound" on Sundays,
 * when 4 Niagara Falls trips joined, and "Westbound" on weekdays. Equal weights where no trip counts are known.
 */
function centroid(points: ReadonlyArray<{ at: LonLat; trips: number }>): LonLat | null {
  if (points.length === 0) return null;
  const weighted = points.every(p => p.trips > 0);
  let lon = 0, lat = 0, total = 0;
  for (const { at: [x, y], trips } of points) {
    const w = weighted ? trips : 1;
    lon += x * w; lat += y * w; total += w;
  }
  return [lon / total, lat / total];
}

const tripsOf = (f: GeoJSON.Feature): number => {
  const n = Number((f.properties as { departuresInDay?: unknown } | null)?.departuresInDay);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function groupFeatures(features: GeoJSON.Feature[], dirId: number): GeoJSON.Feature[] {
  return features.filter(f => (f.properties as { directionId?: number })?.directionId === dirId);
}

/** Mean shape endpoint (headsign side in GTFS vertex order), weighted by trips (CIV-5438). */
export function directionGroupMeanEnd(features: GeoJSON.Feature[], dirId: number): LonLat | null {
  const ends: Array<{ at: LonLat; trips: number }> = [];
  for (const f of groupFeatures(features, dirId)) {
    const coords = lineCoords(f.geometry);
    if (coords.length < 2) continue;
    ends.push({ at: coords[coords.length - 1], trips: tripsOf(f) });
  }
  return centroid(ends);
}

/** Service bearing for a direction_id group: mean shape start → mean shape end, weighted by trips (CIV-5438). */
export function directionGroupBearing(features: GeoJSON.Feature[], dirId: number): number | null {
  const starts: Array<{ at: LonLat; trips: number }> = [];
  const ends: Array<{ at: LonLat; trips: number }> = [];
  for (const f of groupFeatures(features, dirId)) {
    const coords = lineCoords(f.geometry);
    if (coords.length < 2) continue;
    starts.push({ at: coords[0], trips: tripsOf(f) });
    ends.push({ at: coords[coords.length - 1], trips: tripsOf(f) });
  }
  if (starts.length === 0) return null;
  const start = centroid(starts)!;
  const end = centroid(ends)!;
  return bearingDegrees(start[1], start[0], end[1], end[0]);
}

/**
 * Bound labels for direction groups: the agency's listed names, then its buses' signs where its rows carry them (CIV-7708), then the
 * line's shape. By shape, two groups use relative mean-end position
 * (dominant axis); single or 3+ groups fall back to start→end bearing.
 */
export function labelDirectionGroups(
  features: GeoJSON.Feature[],
  dirIds: number[],
  overrides?: Record<string, string>,
): Map<number, string> {
  const labels = new Map<number, string>();
  for (const dirId of dirIds) {
    const label = overrides?.[String(dirId)]?.trim();
    if (label) labels.set(dirId, label);
  }
  if (labels.size === 0) for (const [dirId, word] of signedDirections(features, dirIds)) labels.set(dirId, word);
  const remainingDirIds = dirIds.filter(dirId => !labels.has(dirId));
  if (remainingDirIds.length === 0) return labels;
  const ends = remainingDirIds
    .map(dirId => ({ dirId, end: directionGroupMeanEnd(features, dirId) }))
    .filter((x): x is { dirId: number; end: LonLat } => x.end != null);

  if (ends.length === 1) {
    const bearing = directionGroupBearing(features, ends[0].dirId);
    if (bearing != null) labels.set(ends[0].dirId, cardinalBoundLabel(bearing));
    return labels;
  }

  if (ends.length === 2) {
    const [a, b] = ends;
    const dLon = Math.abs(b.end[0] - a.end[0]);
    const dLat = Math.abs(b.end[1] - a.end[1]);
    if (dLon >= dLat) {
      const [west, east] = a.end[0] <= b.end[0] ? [a, b] : [b, a];
      labels.set(west.dirId, 'Westbound');
      labels.set(east.dirId, 'Eastbound');
    } else {
      const [south, north] = a.end[1] <= b.end[1] ? [a, b] : [b, a];
      labels.set(south.dirId, 'Southbound');
      labels.set(north.dirId, 'Northbound');
    }
    return labels;
  }

  for (const { dirId } of ends) {
    const bearing = directionGroupBearing(features, dirId);
    if (bearing != null) labels.set(dirId, cardinalBoundLabel(bearing));
  }
  return labels;
}

/** Sort direction ids west→east or south→north from mean shape ends. */
export function sortDirectionGroupIds(features: GeoJSON.Feature[], dirIds: number[]): number[] {
  const entries = dirIds.map(dirId => ({ dirId, end: directionGroupMeanEnd(features, dirId) }));
  const sample = entries.find(e => e.end != null)?.end;
  const useLon = sample
    ? entries.every(e => !e.end || Math.abs(e.end[0] - sample[0]) >= Math.abs(e.end[1] - sample[1]))
    : true;
  return [...entries]
    .sort((a, b) => {
      if (!a.end || !b.end) return a.dirId - b.dirId;
      return useLon ? a.end[0] - b.end[0] : a.end[1] - b.end[1];
    })
    .map(e => e.dirId);
}
