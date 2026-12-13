import { describe, expect, it } from 'vitest';
import { buildStopRoutes, rowOwnEdgeText, stopRowHeadway } from '../../../shared/stopRoutes';
import { loneTripWords, withLoneTrips } from '../../../shared/keptRowWords';
import { noNumberRowLabel } from '../../../shared/noticeCopy';
import ttc29json from './fixtures/ttc-29-weekday.json';
import kingston2json from './fixtures/kingston-2-weekday.json';

// CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
// last trip and at its stops"): the stop card counts a lone trip in its trip words, and a stop only lone trips serve gets a row
// with no figure that reads "N trips from X-Y" (the existing words, stopRunsOnlyText).
const ttc29 = ttc29json as unknown as GeoJSON.FeatureCollection;
const kingston2 = kingston2json as unknown as GeoJSON.FeatureCollection;
const noNumber = noNumberRowLabel({ nightView: false });

const withLone = (stopId: string, minutes: number[]) => {
  const fc = structuredClone(ttc29);
  const feature = fc.features.find(f => f.properties?.directionId === 1 && (f.properties as { stopId?: unknown }).stopId == null)!;
  (feature.properties as Record<string, unknown>).stopLoneDepartures = { [stopId]: minutes };
  return { fc, headsign: feature.properties!.headsign as string };
};

describe('a stop only lone trips serve (CIV-4537)', () => {
  const { fc, headsign } = withLone('NEW-STOP', [730, 790]);
  const read = (period: 'midday' | 'amPeak') => buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['NEW-STOP']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period,
  }).flatMap(r => r.branches);

  it('gets a row with no figure that counts the trips and names their hours', () => {
    const [row, ...rest] = read('midday');
    expect(rest).toHaveLength(0);
    expect(row.headsign).toBe(headsign);
    expect(stopRowHeadway(row, 'midday')).toBeNull();
    expect(row.tripsText).toBe(loneTripWords([730, 790], 'midday', noNumber));
    expect(row.tripsText).toMatch(/^2 trips from /);
  });

  it('is left off in a period with none of those trips (a route with no trips here in the period is not listed)', () => {
    expect(read('amPeak')).toEqual([]);
  });
});

describe('a stop the route already has a row at (CIV-4537)', () => {
  it('adds the lone trips to the trip words', () => {
    const fc = structuredClone(ttc29);
    for (const f of fc.features) {
      const figures = (f.properties!.stopPeriodHeadways as Record<string, Record<string, number>> | undefined)?.['2108'];
      if (figures) delete figures.midday;
    }
    const read = (layers: GeoJSON.FeatureCollection) => buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: layers }, day: 'Weekday', period: 'midday',
    }).flatMap(r => r.branches).map(b => b.tripsText);
    const before = read(fc);
    const { fc: after } = withLone('2108', [730]);
    for (const f of after.features) {
      const figures = (f.properties!.stopPeriodHeadways as Record<string, Record<string, number>> | undefined)?.['2108'];
      if (figures) delete figures.midday;
    }
    const counts = (texts: (string | undefined)[]) => texts.reduce((n, t) => n + Number(/^(\d+) trips? from/.exec(t ?? '')?.[1] ?? 0), 0);
    expect(counts(read(after))).toBe(counts(before) + 1);
  });

  it('shows the lone trips where the route row has no trips in the period (Kingston 2 at St. Lawrence College, 4:42 AM)', () => {
    // Dry-run data (2026-12-08): the direction's row at S02070 has no overnight trips, so it is dropped; the lone trip keeps one.
    const rows = buildStopRoutes({
      siblingIdsByAgency: { kingston: new Set(['S02070']) }, routesByAgency: { kingston: new Set(['2']) },
      layers: { kingston: kingston2 }, day: 'Weekday', period: 'overnight',
    }).flatMap(r => r.branches);
    expect(rows.map(b => b.tripsText)).toEqual([loneTripWords([282, 375], 'overnight', noNumber)]);
    expect(rows[0].tripsText).toMatch(/^1 trip from /);
  });

  it('counts a lone trip in its hour; with none the hours are unchanged', () => {
    expect(withLoneTrips({ 9: 2 }, [])).toEqual({ 9: 2 });
    expect(withLoneTrips({ 9: 2 }, [282, 290])).toEqual({ 4: 2, 9: 2 });
  });
});

describe("the stop's first bus counts the lone trips there (CIV-4659)", () => {
  // Kingston 2 toward Division Street: the regular trips start at 6:56 AM at the end of the row, but the lone 6:15 AM trip passes
  // St. Lawrence College (S02070), so that stop's AM peak reads from 6:15 AM. The route card keeps its own edge.
  const rows = (fc: GeoJSON.FeatureCollection) => buildStopRoutes({
    siblingIdsByAgency: { kingston: new Set(['S02070']) }, routesByAgency: { kingston: new Set(['2']) },
    layers: { kingston: fc }, day: 'Weekday', period: 'amPeak',
  }).flatMap(r => r.branches).filter(b => b.headsign === 'Division Street');

  it('reads "from 6:15 AM" at S02070 in the AM peak', () => {
    expect(rows(kingston2).map(b => b.periodText)).toEqual(['every 30 min from 6:15 AM']);
  });

  it('is the lone trip that moves it: without it the stop reads the row\'s own 6:56 AM, and the row itself keeps 6:56 AM', () => {
    const without = structuredClone(kingston2);
    for (const f of without.features) delete (f.properties as Record<string, unknown>).stopLoneDepartures;
    expect(rows(without).map(b => b.periodText)).toEqual(['every 30 min from 6:56 AM']);
    const row = kingston2.features.find(f => f.properties?.headsign === 'Division Street' && (f.properties as { stopId?: unknown }).stopId == null)!;
    expect(rowOwnEdgeText(row.properties as never, 'amPeak')).not.toContain('6:15');
  });
});


// CIV-5486 (#1700): lone trips are left off only where their own destination has a row at the stop, not wherever the direction does.
// TTC 320 weekday at 11902: Eglinton's 4:53 and 5:08 AM lone trips vanished once the Steeles row reached the stop.
describe('lone trips of a destination beside another destination\'s row (CIV-5486)', () => {
  it('keep their own row', () => {
    const fc = structuredClone(ttc29);
    const base = fc.features.find(f => f.properties?.directionId === 1 && (f.properties as { stopId?: unknown }).stopId == null)!;
    const other = structuredClone(base);
    Object.assign(other.properties!, { headsign: 'Eglinton', stopLoneDepartures: { '2108': [730, 790] } });
    fc.features.push(other);
    const rows = buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    }).flatMap(r => r.branches).filter(b => b.directionId === 1);
    expect(rows.map(b => b.headsign)).toContain('Eglinton');
    expect(rows.map(b => b.headsign)).toContain(base.properties!.headsign);
  });
});
