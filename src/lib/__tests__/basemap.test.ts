import { describe, expect, it } from 'vitest';
import { BASEMAP_ATTRIBUTION, DARK_STREETS_BRIGHTNESS, basemapStyle, cartoTiles, showBasemapTheme } from '../basemap';

describe('basemap tiles (CIV-980)', () => {
  it('loads CARTO tiles straight from CARTO with the public key in builds, never through /api', () => {
    for (const style of ['light_all', 'dark_all'] as const) {
      expect(cartoTiles(style, false)).toEqual([`https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}.png?key=cb1_4vgm_1_bddf0dba122b55aa0ea4293a`]);
    }
  });
  it('goes through the dev server under npm run dev, where localhost is not on the key', () => {
    expect(cartoTiles('dark_all', true)).toEqual(['/api/carto-tiles?style=dark_all&z={z}&x={x}&y={y}']);
  });
  it('keeps the full credit line', () => {
    expect(BASEMAP_ATTRIBUTION).toBe('Map tiles by CARTO, under CC BY 3.0. Data by OpenStreetMap, under ODbL.');
  });
  it('builds the one basemap style, with place names by default and without them for the Frequent story (CIV-1168)', () => {
    const tiles = (style: ReturnType<typeof basemapStyle>) => Object.values(style.sources).map(s => (s as { tiles: string[] }).tiles[0]);
    expect(tiles(basemapStyle(true)).map(t => t.match(/rastertiles\/(\w+)\//)?.[1] ?? t.match(/style=(\w+)/)?.[1])).toEqual(['light_all', 'dark_nolabels', 'dark_only_labels']);
    expect(tiles(basemapStyle(false, { labels: false })).map(t => t.match(/rastertiles\/(\w+)\//)?.[1] ?? t.match(/style=(\w+)/)?.[1])).toEqual(['light_nolabels', 'dark_nolabels']);
    expect(basemapStyle(false).layers.map(l => [l.id, (l.layout as { visibility: string }).visibility])).toEqual([['basemap-light', 'none'], ['basemap-dark', 'visible'], ['basemap-dark-names', 'visible']]);
  });
  // CIV-4910 (Ryan, 2026-12-17, picked 1, "1 I suppose"): the dark map's streets dimmed, its place names on top at full brightness.
  it('dims the dark map\'s streets and keeps its place names bright, on a layer of their own above them', () => {
    const style = basemapStyle(false);
    const paint = (id: string) => style.layers.find(l => l.id === id)?.paint as Record<string, number> | undefined;
    expect(DARK_STREETS_BRIGHTNESS).toBeLessThan(1);
    expect(paint('basemap-dark')).toEqual({ 'raster-brightness-max': DARK_STREETS_BRIGHTNESS });
    expect(paint('basemap-dark-names')).toBeUndefined();
    expect(paint('basemap-light')).toBeUndefined();
    expect(style.layers.map(l => l.id).indexOf('basemap-dark-names')).toBeGreaterThan(style.layers.map(l => l.id).indexOf('basemap-dark'));
  });
  it('shows the theme\'s basemap layer and hides the other, skipping a layer not added yet', () => {
    const calls: [string, string][] = [];
    const map = { getLayer: (id: string) => (id === 'basemap-dark' ? {} : undefined), setLayoutProperty: (id: string, _: string, v: string) => { calls.push([id, v]); } };
    showBasemapTheme(map as never, false);
    expect(calls).toEqual([['basemap-dark', 'visible']]);
    const both: [string, string][] = [];
    showBasemapTheme({ getLayer: () => ({}), setLayoutProperty: (id: string, _: string, v: string) => { both.push([id, v]); } } as never, true);
    expect(both).toEqual([['basemap-light', 'visible'], ['basemap-dark', 'none'], ['basemap-dark-names', 'none']]);
  });
});

