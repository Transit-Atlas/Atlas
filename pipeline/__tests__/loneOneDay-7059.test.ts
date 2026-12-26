import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { buildStopRoutes } from '../../shared/stopRoutes';

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
type Trip = [id: string, service: string, start: number, calls: string[], headsign?: string];
const STOPS = ['A', 'B', 'C', 'D', 'E', 'X', 'Y'];
const ALL = ['A', 'B', 'C', 'D', 'E'];
const usual = (starts: number[], service = 'wk', headsign?: string, calls = ALL): Trip[] => starts.map(m => [`${service}${headsign ?? ''}${m}`, service, m, calls, headsign]);

/** From a feed to what the stop card says of the trips at a stop from 9 AM to 3 PM. */
async function tripsAt(stop: string, trips: Trip[]): Promise<(string | undefined)[]> {
  const zip = new JSZip();
  const file = (name: string, ...lines: string[]) => zip.file(name, lines.join('\n') + '\n');
  file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone', 'a,Test,https://example.test,America/New_York');
  file('routes.txt', 'route_id,route_short_name,route_long_name,route_type', 'R,R,,3');
  file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon', ...STOPS.map((s, i) => `${s},Stop ${s},${(40.7 + i * 0.01).toFixed(2)},-73.90`));
  file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
    'wk,1,1,1,1,1,0,0,20260101,20301231', 'mon,1,0,0,0,0,0,0,20260101,20301231', 'rest,0,1,1,1,1,0,0,20260101,20301231',
    'thu,1,1,1,1,0,0,0,20260101,20301231', 'fri,0,0,0,0,1,0,0,20260101,20301231');
  // One shape for each list of stops: trips group by shape, so without one no trip here would run alone on its pattern.
  file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
    ...[...new Set(trips.map(([, , , calls]) => calls.join('')))].flatMap(id => [...id].map((s, i) => `${id},${(40.7 + STOPS.indexOf(s) * 0.01).toFixed(2)},-73.90,${i + 1}`)));
  file('trips.txt', 'route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...trips.map(([id, service, , calls, headsign]) => `R,${service},${id},${headsign ?? 'Far End'},0,${calls.join('')}`));
  file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(([id, , start, calls]) => calls.map((s, i) => `${id},${clock(start + i * 5)},${clock(start + i * 5)},${s},${i + 1}`)));
  const result = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), () => {}, { slug: 'test-lone-one-day', region: null } as never);
  const layer = JSON.parse(result.geojson) as GeoJSON.FeatureCollection;
  // The feed must really hold a one-off trip here, or these tests would pass on any code.
  expect(layer.features.some(f => (f.properties?.stopLoneDepartures as Record<string, number[]> | undefined)?.[stop]?.length)).toBe(true);
  const routes = buildStopRoutes({ siblingIdsByAgency: { x: new Set([stop]) }, routesByAgency: { x: new Set(['R']) }, layers: { x: layer }, day: 'Weekday', period: 'midday' } as never);
  return routes.flatMap(r => r.branches).map(b => (b.tripsText as string | undefined)?.replace(/[\u00a0\u202f]/g, ' '));
}

const PEAKS = [420, 440, 460, 480, 500, 960, 980, 1000, 1020];

describe('a stop card counts one weekday of one-off trips, from the feed to its words (CIV-7059)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-21T08:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });

  it('a trip at 9:10 on Mondays, and ones at 9:12 and 11:12 on the other days, are 2 trips', async () => {
    // Monday alone has 1, so reading the wrong day fails here too.
    const said = await tripsAt('A', [...usual(PEAKS), ...usual([1040], 'rest'), ['m', 'mon', 550, ['A', 'B', 'D', 'E']], ['r', 'rest', 552, ['A', 'C', 'D', 'E']], ['d', 'rest', 672, ['A', 'B', 'C', 'E']]]);
    expect(said).toEqual([expect.stringMatching(/^2 trips/)]);
  });
  it('two usual trips in one minute keep the stop its line when a Monday trip gives way to them', async () => {
    const said = await tripsAt('A', [...usual(PEAKS), ...usual([1040, 1060], 'rest'), ...usual([600]), ['twin', 'wk', 600, ALL], ['m', 'mon', 620, ['A', 'B', 'D', 'E']]]);
    expect(said).toEqual([expect.stringMatching(/^1 trip /)]);
  });
  it("a destination busiest on another weekday than its direction still counts one day's trips", async () => {
    // Far End has 10 trips on Mondays and 13 on other days, so its day is Tuesday, with 2 one-off trips. Near's extra Monday trips make
    // every weekday 15 for the direction, whose day is then the first: Monday, with 1.
    const near = ['A', 'X', 'Y'];
    const said = await tripsAt('B', [
      ...usual(PEAKS), ...usual([1040, 1060], 'rest'), ...usual([400, 410, 415], 'mon', 'Near', near), ...usual([425, 965], 'wk', 'Near', near),
      ['m', 'mon', 550, ['A', 'B', 'D', 'E']], ['r', 'rest', 552, ['A', 'B', 'C', 'E']], ['d', 'rest', 672, ['A', 'B', 'E']],
    ]);
    expect(said.filter(Boolean)).toEqual([expect.stringMatching(/^2 trips/)]);
  });
  it('a destination with one trip Monday to Thursday and two on Fridays says 1 trip (TransLink N19 to New West, CTA 3 to 79th)', async () => {
    const near = ['A', 'X', 'Y'];
    const said = await tripsAt('A', [...usual([...PEAKS, 660]), ...usual([550], 'thu', 'Near', near), ...usual([600, 610], 'fri', 'Near', near)]);
    // The other line is Far End's own 11 AM trip.
    expect(said.filter(Boolean)).toEqual([expect.stringMatching(/^1 trip from 11 AM/), expect.stringMatching(/^1 trip from 9/)]);
  });
});
