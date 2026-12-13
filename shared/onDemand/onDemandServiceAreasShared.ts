import fs from 'node:fs';
import path from 'node:path';
import { ON_DEMAND_PUBLIC } from '../config';

/** GTFS-Flex zone polygons kept as JSON in config/on-demand-geometry/<slug>.json (written by scripts/feeds/generate-flex-service-data.mjs). */
const ON_DEMAND_GEOMETRY_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../config/on-demand-geometry');
export function loadFlexZones(slug: string): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[] {
  return JSON.parse(fs.readFileSync(path.join(ON_DEMAND_GEOMETRY_DIR, `${slug}.json`), 'utf8')) as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[];
}
/**
 * Standalone on-demand agencies stay out of the public catalog until the launch flag flips (CIV-23). The data carries only the
 * flags; the app adds the beta notice's words from noticeCopy when it loads them (onDemandLoader), so no text lives here (CIV-3189).
 */
export const ON_DEMAND_ROLLOUT: { shows?: 'preview' } = ON_DEMAND_PUBLIC
  ? {}
  : { shows: 'preview' };

export function polygonFeature(
  agencySlug: string,
  sourceUrl: string,
  sourceLabel: string,
  coordinates: [number, number][],
  areaName?: string,
): GeoJSON.Feature<GeoJSON.Polygon> {
  return {
    type: 'Feature',
    properties: { agencySlug, serviceType: 'on-demand', sourceUrl, sourceLabel, ...(areaName ? { areaName } : {}) },
    geometry: { type: 'Polygon', coordinates: [coordinates] },
  };
}
