import { describe, expect, it } from 'vitest';
import type { DayType, ShapeProperties, TimePeriod } from '../cardTypes';
import { buildRouteFacts } from '../routeFacts';
import { buildCurrentRoute } from '../routeCardRoute';
import { findVariantFamily } from '../routeVariants';

// CIV-6408: buildCurrentRoute copied every feature of every layer (the whole TTC) before picking the route's own, on each
// call, several calls a render; Studio's route card waited seconds on it. It now picks first and copies only those. This
// is the old selection, kept here to show the same features come back in the same order.
function selectedBefore(selectedRoute: string, layers: Record<string, GeoJSON.FeatureCollection>, day: DayType, period: TimePeriod) {
  const all = Object.entries(layers)
    .flatMap(([slug, fc]) => fc.features.map(f => ({ ...f, properties: { ...f.properties, agencySlug: slug } })))
    .filter(f => { const p = f.properties as unknown as ShapeProperties; return p.routeId && (p.day === undefined || p.day === day); });
  let features = all.filter(f => buildRouteFacts(f.properties as unknown as ShapeProperties).key === selectedRoute);
  if (!features.length) return null;
  const first = features[0].properties as unknown as ShapeProperties & { agencySlug: string };
  const slug = first.agencySlug;
  const fam = findVariantFamily(all.filter(f => (f.properties as { agencySlug: string }).agencySlug === slug).map(f => f.properties as unknown as ShapeProperties), first.routeShortName ?? null, period, slug);
  if (fam) {
    const ids = new Set(fam.members.map(m => m.routeId));
    ids.delete(String(first.routeId));
    features = [...features, ...all.filter(f => (f.properties as { agencySlug: string }).agencySlug === slug && ids.has(String((f.properties as unknown as ShapeProperties).routeId)))];
  }
  return features;
}

const feature = (p: Partial<ShapeProperties> & Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { headway: 10, headwaysByPeriod: { midday: 10, amPeak: 8 }, ...p } });
const layers: Record<string, GeoJSON.FeatureCollection> = {
  ttc: { type: 'FeatureCollection', features: [
    feature({ routeId: '504', routeShortName: '504', routeVariant: 'A', day: 'Weekday', directionId: 0, headsign: 'Dundas West' }),
    feature({ routeId: '504', routeShortName: '504', day: 'Saturday', directionId: 0, headsign: 'Dundas West' }),
    feature({ routeId: '504B', routeShortName: '504', routeVariant: 'B', day: 'Weekday', directionId: 1, headsign: 'Broadview', headwaysByPeriod: { midday: 12 } }),
    feature({ routeId: '505', routeShortName: '505', day: 'Weekday', directionId: 0 }),
    feature({ routeId: '505', routeShortName: '505', directionId: 1 }),
    feature({ stopId: 's1', routeIds: ['504'] }),
  ] },
  yrt: { type: 'FeatureCollection', features: [feature({ routeId: '504', routeShortName: '504', day: 'Weekday', directionId: 0 })] },
};

describe('the route card picks the route before copying (CIV-6408)', () => {
  for (const [key, day] of [['ttc::504', 'Weekday'], ['ttc::504', 'Saturday'], ['ttc::505', 'Weekday'], ['yrt::504', 'Weekday'], ['ttc::999', 'Weekday']] as const) {
    it(`${key} on ${day}: the same features, in the same order, as before`, () => {
      const now = buildCurrentRoute(key, layers, day, 'midday');
      const before = selectedBefore(key, layers, day, 'midday');
      expect(now == null).toBe(before == null);
      if (!now || !before) return;
      // The card reads each feature at the map's stop afterwards; compare what was picked by id, slug, day and direction.
      const pick = (fs: readonly GeoJSON.Feature[]) => fs.map(f => { const p = f.properties as Record<string, unknown>; return [p.agencySlug, p.routeId, p.day, p.directionId, p.headsign]; });
      expect(pick(now.features)).toEqual(pick(before));
    });
  }

  it('leaves the layers\' own features untouched', () => {
    const copy = structuredClone(layers);
    buildCurrentRoute('ttc::504', layers, 'Weekday', 'midday');
    expect(layers).toEqual(copy);
  });
});
