import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../config';
import { fewOwnTripsWords } from '../keptRowWords';
import { readCardAtMapStop } from '../routeCardMapStop';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import type { ShapeProperties } from '../cardTypes';
import fixtures from './fixtures/one-of-several-6775.json';

// CIV-6775 (Strategy, 2026-12-24). Live release release-my1wkmxm.
function rows(key: keyof typeof fixtures, agency: string): ShapeProperties[] {
  const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features);
  return features.map(f => ({ ...f.properties, agencySlug: agency }) as unknown as ShapeProperties);
}

describe('a row with one bus at the map’s stop and 3 or more at its last stop never says "1 trip" (CIV-6775)', () => {
  const evening = (change: Partial<Record<PeriodKey, number>>) => rows('actransit-65', 'actransit').filter(d => d.headsign === 'Downtown Berkeley').map(readCardAtMapStop).map(d => {
    const ref = Object.entries(d.stopOwnDepartures ?? {}).filter(([, at]) => at?.evening === 1).map(([stop]) => stop);
    const stopOwnDepartures = Object.fromEntries(Object.entries(d.stopOwnDepartures ?? {}).map(([stop, at]) => [stop, ref.includes(stop) ? { ...at, ...change } : at]));
    return fewOwnTripsWords({ ...d, stopOwnDepartures } as ShapeProperties, 'evening')?.trips;
  });
  it('AC Transit 65 to Downtown Berkeley, weekday evening: the row with 1 of 3 there gives no trip count; with 2 there it says 2', () => {
    expect(evening({})).toEqual([undefined, 2]);
    expect(evening({ evening: 2 })).toEqual([2, 2]);
  });
});
