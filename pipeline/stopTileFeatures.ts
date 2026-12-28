/**
 * An agency's stops as the map's tiles take them, for both tile builds. CIV-7785: a stop with no place is left out and named
 * in the log: tippecanoe ends the whole build on a point at null,null (code 107). The feed check stops ordinary stops
 * without one, but GTFS lets a boarding area or generic node have none, and a trip can name it.
 */
import type { Feature } from './pmtilesFeatures.js';

interface CompactStop { name?: string; lat?: number | string | null; lon?: number | string | null }

/** The stop's position, or null where either half isn't a number. */
export function stopPlace(stop: { lat?: unknown; lon?: unknown } | null | undefined): { lat: number; lon: number } | null {
  const lat = parseFloat(String(stop?.lat)), lon = parseFloat(String(stop?.lon));
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

/** `data` is a stops file: the compact index (stop id -> name and place), or the older GeoJSON. */
export function stopTileFeatures(slug: string, data: unknown, warn: (line: string) => void = console.warn): Feature[] {
  const old = (data as { features?: Feature[] }).features;
  const all: Feature[] = old ?? Object.entries(data as Record<string, CompactStop>).map(([stopId, s]) => ({
    type: 'Feature',
    properties: { stopId, name: s?.name || '', agencySlug: slug },
    geometry: { type: 'Point', coordinates: [stopPlace(s)?.lon, stopPlace(s)?.lat] },
  }) as Feature);
  const placeless: string[] = [];
  const kept = all.filter(f => {
    const at = (f.geometry as { coordinates?: unknown[] } | null)?.coordinates;
    if (stopPlace({ lon: at?.[0], lat: at?.[1] })) return true;
    placeless.push(String(f.properties?.stopId ?? f.properties?.name ?? '?'));
    return false;
  });
  if (placeless.length) warn(`  [warn] ${slug}: ${placeless.length} stop(s) with no location left off the map: ${placeless.slice(0, 10).join(', ')}${placeless.length > 10 ? ` and ${placeless.length - 10} more` : ''}`);
  for (const f of kept) {
    f.properties = f.properties || {};
    f.properties.agencySlug = slug;
    if (Array.isArray(f.properties.routes)) f.properties.routes = f.properties.routes.join(',');
  }
  return kept;
}
