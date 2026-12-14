/**
 * Prepare one agency's published route FeatureCollection for PMTiles (or other
 * flat-prop consumers).
 *
 * Re-stamps worst-direction headways with current product rules before flattening
 * period keys for MapLibre filters. Published Atlas JSON can still carry pre-fix
 * stamps (e.g. TTC 63 midday worst 175 from an unsustained St Clair short-turn);
 * tiles must not bake those in just because the GeoJSON was last processed under
 * older stamp logic. Client GeoJSON loads restamp in agencyGeo/geoWorker — this
 * is the same contract for the tile path.
 */
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize.js';
import { flattenPeriodHeadwayProps, pickTileRouteProperties } from '../shared/pmtilesProps.js';
import { SHARED_STRETCH_KEYS } from './sharedStretch.js';
import { STRETCH_SHADOW_KEYS } from './tripSetShadow.js';

export type RouteFeatureForTiles = {
  type: string;
  properties: Record<string, unknown> | null | undefined;
  geometry: { type: string; coordinates?: unknown };
};

/** Mutates features in place; returns LineString route features only. */
export function prepareAgencyRouteFeaturesForTiles(
  features: RouteFeatureForTiles[],
  agencySlug: string,
): RouteFeatureForTiles[] {
  // Older published GeoJSON predates periodCoverageHeadway but still carries
  // maxGapByPeriod; preserve that full-window bound, then stamp route-level
  // worst-direction values over the whole FC (including any non-LineString) so
  // route+day groups are complete. The client applies the same normalization on
  // load, so the in-memory filter reads the same inputs as the tiles.
  normalizeRouteFilterFeatures(features as Parameters<typeof normalizeRouteFilterFeatures>[0]);

  const out: RouteFeatureForTiles[] = [];
  for (const f of features) {
    if (f.geometry?.type !== 'LineString') continue;
    f.properties = f.properties || {};
    f.properties.agencySlug = agencySlug;
    // Shared-stretch values (CIV-82) are read from agency JSON only (frequency overlay,
    // stop popups). Tiles would only stringify them, so they stay out and tiles are unchanged.
    for (const key of SHARED_STRETCH_KEYS) delete f.properties[key];
    // Frequency focus step 3 shadow fields: JSON only, so the tiles stay byte-identical.
    for (const key of STRETCH_SHADOW_KEYS) delete f.properties[key];
    flattenPeriodHeadwayProps(f.properties);
    // Keep only what the map reads from a tile; the nested tables stay in the agency JSON.
    f.properties = pickTileRouteProperties(f.properties);
    out.push(f);
  }
  return out;
}
