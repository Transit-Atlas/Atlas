/**
 * A city with a ready-made link-preview map picture (CIV-1175). The one definition: shared/shareCities.ts, which
 * scripts/build/build-share-cities.ts generates, imports it rather than writing it out again (CIV-5434).
 *
 * - center: the main city's downtown ([lat, lon]): where its picture is framed, and the fallback distance check.
 * - bbox: [south, west, north, east], as in shared/data/area-index.json.
 * - rings: the area's official boundary simplified to about 1 km, as [lon, lat] rings.
 */
export interface ShareCity {
  slug: string;
  name: string;
  center: [number, number];
  bbox: [number, number, number, number];
  rings: Array<Array<[number, number]>>;
}
