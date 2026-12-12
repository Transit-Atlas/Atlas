import type * as maplibregl from 'maplibre-gl';

/** What each GeoJSON source was last given; a source added by addMapLayers starts empty. */
const lastData = new WeakMap<maplibregl.GeoJSONSource, GeoJSON.Feature[] | 'empty'>();

const isEmpty = (data: GeoJSON.FeatureCollection) => data.features.length === 0;

/**
 * CIV-4993: gives a GeoJSON source new data only when it changed. Every setData makes MapLibre re-parse the source's
 * tiles in view, and on the home page's start the empty overlays (local routes, section colours, frequency segments,
 * shared-hover segments) were handed a fresh empty collection on each render: about 160 tile re-parses before anything
 * was drawn on them. The same features list again, or empty again, is skipped.
 */
export function setSourceData(source: maplibregl.GeoJSONSource, data: GeoJSON.FeatureCollection): void {
  const last = lastData.get(source) ?? 'empty';
  if (last === data.features || (last === 'empty' && isEmpty(data))) return;
  source.setData(data);
  lastData.set(source, isEmpty(data) ? 'empty' : data.features);
}
