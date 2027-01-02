import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { dropShortTurnStopsOthersServe, makeAbsorbedStopValues, type AbsorbedStopContext } from '../absorbedStopValues';
import { computePeriodHeadways } from '../headway/periods';

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** The one weekday row toward Broadview of TTC 305. */
function weekdayBroadview(result: { geojson: string }): any {
  const rows = JSON.parse(result.geojson).features
    .map((feature: any) => feature.properties)
    .filter((p: any) => p.stopId == null && p.routeShortName === '305' && p.day === 'Weekday'
      && p.directionId === 0 && p.headsign === 'Broadview');
  expect(rows).toHaveLength(1);
  return rows[0];
}

/** The TTC 305 fixture with the weekday full line to Broadview (shp-305-03) cut from 10 trips to 7, under OWN_ROW_MIN_DAY_TRIPS. */
async function thinFull(): Promise<JSZip> {
  const zip = await JSZip.loadAsync(await fixtureZip('ttc-305-absorbed-stops'));
  const [head, ...rows] = (await zip.file('trips.txt')!.async('string')).trim().split(/\r?\n/);
  const cols = head.split(',');
  const isFullWeekday = (c: string[]) => c[cols.indexOf('service_id')] === '1' && c[cols.indexOf('shape_id')] === 'shp-305-03';
  let cut = 0;
  const kept = rows.filter(l => !(isFullWeekday(l.split(',')) && cut++ < 3));
  zip.file('trips.txt', [head, ...kept].join('\n'));
  return zip;
}

describe('stops of patterns a row absorbs (CIV-3943)', () => {
  // Real TTC feed (2026-11-01 to 12-21), route 305 Eglinton East night bus. The weekday row to
  // Broadview is drawn on one pattern; another pattern it absorbs serves stop 1759, which the
  // drawn line never reaches. That stop had no weekday value, so its card showed nothing for 305.
  // CIV-4916 (Ryan, 2026-12-10): the full line to Broadview (10 weekday trips, on to 1759) runs at least
  // OWN_ROW_MIN_DAY_TRIPS trips at a regular frequency, so it gets the row and the drawn line over the 14-trip short turn.
  it('draws the full line, with stop 1759, over the short turn to the same place (CIV-4916)', async () => {
    const row = weekdayBroadview(await processGtfsBuffer(await fixtureZip('ttc-305-absorbed-stops'), undefined, { slug: 'ttc' }));
    expect(row.stopOrder).toContain('1759');
    expect(row.stopPeriodHeadways['1759']).toEqual({ overnight: 20 });
    // CIV-4916 (Ryan, 2026-12-11): "The headline wait is read on the stretch the full line and its short-turn version both
    // serve." The headline reads to the short turn's end (every 14, as when the short turn was drawn), not the full line's 20.
    expect(row.headway).toBe(14);
  });

  // With the full line under OWN_ROW_MIN_DAY_TRIPS weekday trips, the short turn keeps the row and 1759 is an absorbed stop.
  it('gives the absorbed stop a value on the row, without adding it to the drawn line', async () => {
    const row = weekdayBroadview(await processGtfsBuffer(await (await thinFull()).generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'ttc' }));
    expect(row.stopPeriodHeadways['1759']?.overnight).toBeGreaterThan(0);
    expect(row.stopOrder ?? []).not.toContain('1759');
  });

  // CIV-6706: with one full-line trip a day the full line is not rated, and it is no short turn, so 1759 had no value. NJ
  // Transit's Gladstone Branch trains from New York Penn are the real case; only the routes an agency names take this.
  it('gives a stop only a one-trip full line serves a value, on the routes the agency names', async () => {
    const zip = await thinFull();
    const [head, ...rows] = (await zip.file('trips.txt')!.async('string')).trim().split(/\r?\n/);
    const cols = head.split(',');
    const at = (l: string, name: string) => l.split(',')[cols.indexOf(name)];
    let kept = 0;
    zip.file('trips.txt', [head, ...rows.filter(l => at(l, 'shape_id') !== 'shp-305-03' || (at(l, 'service_id') === '1' && kept++ < 1))].join('\n'));
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const off = weekdayBroadview(await processGtfsBuffer(buf, undefined, { slug: 'ttc' }));
    const on = weekdayBroadview(await processGtfsBuffer(buf, undefined, { slug: 'ttc', unratedPatternStopRoutes: ['305'] }));
    const other = weekdayBroadview(await processGtfsBuffer(buf, undefined, { slug: 'ttc', unratedPatternStopRoutes: ['34'] }));
    expect(off.stopPeriodCoverageHeadways).not.toHaveProperty('1759');
    expect(on.stopPeriodCoverageHeadways).toHaveProperty('1759');
    expect(on.stopOrder).toEqual(off.stopOrder);
    expect([on.headway, on.tier, on.departuresInDay]).toEqual([off.headway, off.tier, off.departuresInDay]);
    expect(other).toEqual(off);
  });

  // Miami-Dade 272 and 288 (dry run 47707614722): two routes with the same two headsigns. 288's row gained values at stops only
  // 272 serves, as absorbed values read every trip on a shape. Here a made-up route 399 runs copies of 305's trips to stop 1759
  // on the same shapes, under the same headsign, 2 minutes later: 305's value there must stay its own 20, not the pair's.
  it('reads only the row\'s own route\'s trips on an absorbed shape another route also runs', async () => {
    const zip = await thinFull();
    const own = weekdayBroadview(await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'ttc' })).stopPeriodHeadways['1759'];
    expect(own?.overnight).toBeGreaterThan(0);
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
    const row = weekdayBroadview(await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'ttc' }));
    expect(row.stopOrder ?? []).not.toContain('1759');
    expect(row.stopPeriodHeadways['1759']).toEqual(own);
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

// CIV-7566: Brampton 1 to Queen East at stop 7520, weekday 9 AM to 3 PM (week of December 7, 2026). Every bus there is signed 1A, a pattern the row absorbs, so
// the stop's "every 33" comes from this step, and so must the mark that its waits run to 54.
describe('evenness at an absorbed stop (CIV-7566)', () => {
  const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
  const QUEEN_EAST = at('9:10 9:26 9:51 10:35 11:07 11:33 12:07 12:43 13:15 13:51 14:45');
  const row = (times: number[], shortTurn = false) => {
    const feature = { type: 'Feature', geometry: null, properties: { routeId: '1', routeShortName: '1', day: 'Weekday' } } as unknown as AbsorbedStopContext['feature'];
    const shortTurnStopsOf: AbsorbedStopContext['shortTurnStopsOf'] = new Map();
    makeAbsorbedStopValues({
      feature, day: 'Weekday', shortName: '1', isMapless: false, absorbedShapesOf: new Map([[feature, { shapes: [{ shapeId: '1A', headsigns: [], shortTurn }], drawnHeadsigns: [] }]]),
      featureShapeId: new Map(), stopDepsByShapeRoute: new Map([['1A::Weekday::1', new Map([['7520', times]])]]), departuresOf: new WeakMap(), childToParent: new Map(), ownCoverageStopsOf: new Map(), shortTurnStopsOf,
      computeStopValues: () => ({ allStopHw: { 7520: 33 }, allStopPeriodHw: { 7520: computePeriodHeadways(times) }, allStopPeriodCoverageHw: { 7520: {} } }),
    } as unknown as AbsorbedStopContext)(new Set());
    return { feature, shortTurnStopsOf };
  };

  it('marks a stop whose buses don\'t come evenly', () => {
    const { feature } = row(QUEEN_EAST);
    expect((feature.properties.stopPeriodHeadways as Record<string, unknown>)['7520']).toMatchObject({ midday: 33 });
    expect(feature.properties.stopUneven).toMatchObject({ 7520: { own: { midday: { longest: 54 } } } });
  });
  it('leaves an even one alone', () => {
    expect(row(at('9:00 9:30 10:00 10:30 11:00 11:30 12:00 12:30 13:00 13:30 14:00 14:30')).feature.properties.stopUneven).toBeUndefined();
  });
  it('takes the mark off with the value where another row reads the stop', () => {
    const { feature, shortTurnStopsOf } = row(QUEEN_EAST, true), other = { properties: { routeShortName: '1', day: 'Weekday', stopHeadways: { 7520: 20 } } } as unknown as AbsorbedStopContext['feature'];
    dropShortTurnStopsOthersServe([feature, other], shortTurnStopsOf);
    expect(feature.properties.stopPeriodHeadways).toEqual({});
    expect(feature.properties.stopUneven).toEqual({});
  });
});
