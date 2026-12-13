import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { dropShortTurnStopsOthersServe } from '../absorbedStopValues';

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('stops of patterns a row absorbs (CIV-3943)', () => {
  // Real TTC feed (2026-11-01 to 12-21), route 305 Eglinton East night bus. The weekday row to
  // Broadview is drawn on one pattern; another pattern it absorbs serves stop 1759, which the
  // drawn line never reaches. That stop had no weekday value, so its card showed nothing for 305.
  it('gives the absorbed stop a value on the row, without adding it to the drawn line', async () => {
    const result = await processGtfsBuffer(await fixtureZip('ttc-305-absorbed-stops'), undefined, { slug: 'ttc' });
    const rows = JSON.parse(result.geojson).features
      .map((feature: any) => feature.properties)
      .filter((p: any) => p.stopId == null && p.routeShortName === '305' && p.day === 'Weekday'
        && p.directionId === 0 && p.headsign === 'Broadview');
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.stopPeriodHeadways['1759']).toEqual({ overnight: 20 });
    expect(row.stopOrder ?? []).not.toContain('1759');
  });

  // Miami-Dade 272 and 288 (dry run 47707614722): two routes with the same two headsigns. 288's row gained values at stops only
  // 272 serves, as absorbed values read every trip on a shape. Here a made-up route 399 runs copies of 305's trips to stop 1759
  // on the same shapes, under the same headsign, 2 minutes later: 305's value there must stay its own 20, not the pair's.
  it('reads only the row\'s own route\'s trips on an absorbed shape another route also runs', async () => {
    const zip = await JSZip.loadAsync(await fixtureZip('ttc-305-absorbed-stops'));
    const read = async (f: string) => (await zip.file(f)!.async('string')).trim().split(/\r?\n/);
    const [tripHead, ...trips] = await read('trips.txt');
    const [stHead, ...stopTimes] = await read('stop_times.txt');
    const tc = tripHead.split(','), sc = stHead.split(',');
    const at = (cols: string[], name: string) => cols.indexOf(name);
    const servesStop = new Set(stopTimes.map(l => l.split(',')).filter(c => c[at(sc, 'stop_id')] === '1759').map(c => c[at(sc, 'trip_id')]));
    const copied = trips.map(l => l.split(',')).filter(c => servesStop.has(c[at(tc, 'trip_id')]));
    expect(copied.length).toBeGreaterThan(0);
    const ids = new Set(copied.map(c => c[at(tc, 'trip_id')]));
    const shift = (t: string) => { const [h, m, s] = t.split(':').map(Number); const x = h * 60 + m + 2; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`; };
    const newTrips = copied.map(c => c.map((v, i) => (i === at(tc, 'trip_id') ? `x${v}` : i === at(tc, 'route_id') ? '399' : v)).join(','));
    const newStopTimes = stopTimes.map(l => l.split(',')).filter(c => ids.has(c[at(sc, 'trip_id')]))
      .map(c => c.map((v, i) => (i === at(sc, 'trip_id') ? `x${v}` : (i === at(sc, 'arrival_time') || i === at(sc, 'departure_time')) && v ? shift(v) : v)).join(','));
    const routes = await read('routes.txt');
    zip.file('routes.txt', [...routes, '399,1,399,Not Dundas,,3,,0054A6,FFFFFF'].join('\n'));
    zip.file('trips.txt', [tripHead, ...trips, ...newTrips].join('\n'));
    zip.file('stop_times.txt', [stHead, ...stopTimes, ...newStopTimes].join('\n'));
    const result = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'ttc' });
    const rows = JSON.parse(result.geojson).features
      .map((feature: any) => feature.properties)
      .filter((p: any) => p.stopId == null && p.routeShortName === '305' && p.day === 'Weekday'
        && p.directionId === 0 && p.headsign === 'Broadview');
    expect(rows).toHaveLength(1);
    expect(rows[0].stopPeriodHeadways['1759']).toEqual({ overnight: 20 });
  });

  // Real CapMetro feed, route 392 Kramer Station WB, weekday. The row is drawn on shape 3850 (5 trips at stop 5335, which sits
  // off the drawn line) and absorbs shapes 3849, 3851, 3853, 3854 and 3855 (20 more trips there). The stop's value read only the
  // absorbed 20 trips (midday 51 min); the row's 25 trips there give 35.
  it('counts the drawn pattern\'s own trips at an absorbed stop it also serves', async () => {
    const result = await processGtfsBuffer(await fixtureZip('capmetro-335-392-243'), undefined, { slug: 'capmetro' });
    const rows = JSON.parse(result.geojson).features
      .map((feature: any) => feature.properties)
      .filter((p: any) => p.stopId == null && p.routeShortName === '392' && p.day === 'Weekday' && p.directionId === 1);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.stopOrder ?? []).not.toContain('5335');
    expect(row.stopPeriodHeadways['5335']).toEqual({ amPeak: 35, midday: 35, pmPeak: 35, evening: 35 });
  });

  // Real RTD feed (2026-09-27 to 2027-01-02), route 15 weekday only. Toward Union Station Downtown, 7 trips start at
  // 13th Ave & Lisbon St (35399) on a shape shorter than the line, which the analysis leaves out as a short turn. The stop
  // had no 15 value, so its card and stop_frequency listed no route 15 (CIV-4215, #1372). Its own trips now give it one.
  it('gives a stop only a short-turn variant leaves from a value on the row, without adding it to the drawn line', async () => {
    const result = await processGtfsBuffer(await fixtureZip('rtd-15-short-turn-stop'), undefined, { slug: 'rtd-denver' });
    const rows = JSON.parse(result.geojson).features
      .map((feature: any) => feature.properties)
      .filter((p: any) => p.stopId == null && p.routeShortName === '15' && p.day === 'Weekday' && p.directionId === 1);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.stopOrder ?? []).not.toContain('35399');
    expect(row.stopPeriodCoverageHeadways?.['35399']).toBeDefined();
    expect(row.stopPeriodHeadways?.['35399']?.pmPeak).toBe(31);
  });

  // CIV-4215 dry run: GO 21 Saturday at Square One and Freedom L-SAT's loop changed what the stop card already showed when
  // another row of the route read the stop. A short-turn-only value stays only where no other row of the route reads it.
  it('drops a short-turn-only stop value where another row of the same route and day already has one', () => {
    const row = (headsign: string, stopHeadways: Record<string, number>, day = 'Saturday') => ({
      type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [] },
      properties: { routeShortName: '21', day, headsign, stopHeadways: { ...stopHeadways }, stopPeriodHeadways: Object.fromEntries(Object.keys(stopHeadways).map(s => [s, { amPeak: 30 }])), stopPeriodCoverageHeadways: Object.fromEntries(Object.keys(stopHeadways).map(s => [s, { amPeak: 30 }])) },
    });
    const main = row('Union Station', { a: 34 });
    const short = row('Union Station', { a: 30, b: 30 });
    const sunday = row('Union Station', { c: 30 }, 'Sunday');
    const features = [main, short, sunday] as never[];
    dropShortTurnStopsOthersServe(features, new Map([[short as never, new Set(['a', 'b'])], [sunday as never, new Set(['c'])]]));
    expect(Object.keys(short.properties.stopHeadways)).toEqual(['b']);
    expect(Object.keys(short.properties.stopPeriodHeadways)).toEqual(['b']);
    expect(Object.keys(short.properties.stopPeriodCoverageHeadways)).toEqual(['b']);
    expect(main.properties.stopHeadways).toEqual({ a: 34 });
    expect(Object.keys(sunday.properties.stopHeadways)).toEqual(['c']);
  });
});
