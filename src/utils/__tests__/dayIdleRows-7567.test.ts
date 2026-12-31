// CIV-7567: by day, a destination with no bus of its own leaves a stop card only where the lines left count every bus of the route that leaves.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../../shared/config';
import type { LeavingHoursByStop } from '../../../shared/leavingHours';
import { buildStopRoutes, stopRoutePeriodBits } from '../../../shared/stopRoutes';

type Props = Record<string, any>;
/** The signs on one stop's card, from its saved features, with the hours or the rows changed. */
const signs = (file: string, slug: string, period: PeriodKey, { hours, change }: { hours?: (saved: LeavingHoursByStop) => LeavingHoursByStop | undefined; change?: (row: Props) => void } = {}) => {
  const { features, leaving } = JSON.parse(readFileSync(resolve(__dirname, 'fixtures', file), 'utf8')) as { features: GeoJSON.Feature[]; leaving: LeavingHoursByStop };
  const rows = features.map(f => f.properties as Props), points = rows.filter(p => p.stopId != null), lines = rows.filter(p => p.stopId == null);
  if (change) lines.forEach(change);
  return buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set(points.map(p => p.stopId as string)) }, routesByAgency: { [slug]: new Set(lines.map(p => p.routeId as string)) },
    routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits(points as never) }, layers: { [slug]: { type: 'FeatureCollection', features } }, day: 'Weekday', period,
    leavingByAgency: { [slug]: { hours: hours ? hours(leaving) : leaving, stationOf: id => points.find(p => p.stopId === id)?.parentStation } },
  }).flatMap(r => r.branches.map(b => b.headsign));
};
const TRIMET = ['trimet-100-9833-weekday-7567.json', 'trimet', 'late'] as const, CLEVELAND = 'Cleveland Ave MAX Station';
const METRO_NORTH = ['mnr-2-54-weekday-7567.json', 'mnr', 'evening'] as const;

describe('a destination with no bus of its own, by day (CIV-7567)', () => {
  it('TriMet 100 at Quatama keeps Cleveland Ave late on a weekday, all that shows the trains to Ruby Junction', () => {
    expect(signs(...TRIMET)).toContain(CLEVELAND);
  });
  // The 7:05 PM to Mt Vernon West is saved with North White Plains' lone trips, so counting those hid it.
  it('Metro-North 2 at Melrose keeps Southeast on a weekday evening, as no line names Mt Vernon West', () => {
    expect(signs(...METRO_NORTH)).toContain('Southeast');
  });
  it('stays where the hours aren\'t saved, or aren\'t known', () => {
    expect(signs(...METRO_NORTH, { hours: () => undefined })).toContain('Southeast');
    expect(signs(...METRO_NORTH, { hours: saved => ({ 2: { 54: ['6?'.padEnd(24, '?'), ...saved['2']['54'].slice(1)] } }) })).toContain('Southeast');
  });
  it('goes where the lines left count every bus that leaves', () => {
    const every = (row: Props) => { if (row.headsign === 'North White Plains') row.stopOwnDepartures['54'].evening = 6; };
    const left = signs(...METRO_NORTH, { change: every });
    expect(left).toContain('North White Plains');
    expect(left).not.toContain('Southeast');
  });
});
