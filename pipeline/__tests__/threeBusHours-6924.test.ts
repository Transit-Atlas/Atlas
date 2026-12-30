import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../shared/config';
import { attachStopEdges, extractStopEdges, type AgencyStopEdges } from '../../shared/stopEdges';
import { buildStopRoutes, stopRouteDirectionGap, stopRowHeadway } from '../../shared/stopRoutes';
import { packThreeBusHours, threeBusHoursAt } from '../../shared/stopThreeHours';
import { processGtfsBuffer } from '../process-core';
import { threeBusHours } from '../threeBusHours';

// CIV-6924 (Ryan, 2026-12-26, picked 1): 3 buses more than an hour apart read as trips, with the hours they leave this stop.
const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const plain = (words: string | null | undefined) => words?.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' ');

describe('the hours a row\u2019s 3 buses leave a stop (CIV-6924)', () => {
  it('first and last hour, only for exactly 3 buses over more than an hour, never overnight', () => {
    expect(threeBusHours(at('15:17 16:47 18:17'))).toEqual({ pmPeak: [15, 18] });
    expect(threeBusHours(at('15:17 16:47'))).toEqual({});
    expect(threeBusHours(at('15:17 16:17 17:17 18:17'))).toEqual({});
    expect(threeBusHours(at('15:17 15:47 16:17'))).toEqual({});
    expect(threeBusHours(at('2:10 3:40 5:10'))).toEqual({});
    expect(threeBusHours([23 * 60 + 5, 30, 110]).late).toEqual([23, 25]);
  });

  it('come back from the file as they went in, a loop\u2019s stop and one off the row\u2019s order too', () => {
    const order = ['a', 'b', 'c', 'd', 'a'], stops = { a: { midday: [9, 13] as [number, number] }, b: { midday: [9, 13] as [number, number] }, c: { midday: [9, 13] as [number, number], late: [23, 25] as [number, number] }, x: { midday: [9, 14] as [number, number] } };
    const packed = packThreeBusHours(stops, order);
    expect(packed).toEqual({ midday: { '9-13': '1-2,4', '9-14': '=x' }, late: { '23-25': '2' } });
    expect(threeBusHoursAt(packed, order, ['a', 'b', 'c', 'd', 'x'])).toEqual(stops);
    expect(threeBusHoursAt(packed, order, ['d'])).toBeUndefined();
  });

  it('a built route says its trips at every stop, in that stop\u2019s own hours', async () => {
    const zip = new JSZip(), hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
    const trips: string[] = [], times: string[] = [];
    at('9:55 11:55 13:55 15:17 16:47 18:17').forEach(m => { trips.push(`r,day,t${m},Terminal,0,sh`); ['a', 'b', 'c'].forEach((stop, i) => times.push(`t${m},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`)); });
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\nx,X,http://x.example,America/New_York\n');
    zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\nr,x,10,Ten,3\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\na,A,41.60,-83.55\nb,B,41.62,-83.55\nc,C,41.64,-83.55\n');
    zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,41.60,-83.55,1\nsh,41.62,-83.55,2\nsh,41.64,-83.55,3\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nday,1,1,1,1,1,0,0,20261201,20270228\n');
    zip.file('trips.txt', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...trips].join('\n'));
    zip.file('stop_times.txt', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...times].join('\n'));
    const { geojson } = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'x' });
    const features = JSON.parse(geojson).features, file = extractStopEdges(features);
    expect(JSON.stringify(features)).not.toContain('stopThreeBusHours');
    const line = (stop: string, period: PeriodKey, saved = file) => {
      const rows = attachStopEdges(features as Array<{ properties: Record<string, any> }>, saved, [stop]).filter(f => (f as { geometry?: { type?: string } }).geometry?.type !== 'Point');
      const [route] = buildStopRoutes({ siblingIdsByAgency: { x: new Set([stop]) }, routesByAgency: { x: new Set(['r']) }, layers: { x: { type: 'FeatureCollection', features: rows } } as never, day: 'Weekday', period, branchReadings: true });
      const [row] = route.branches;
      return stopRowHeadway(row, period) ?? plain(row.tripsText);
    };
    expect([line('a', 'midday'), line('b', 'midday')]).toEqual(['3 trips from 9 AM–2 PM', '3 trips from 10 AM–3 PM']);
    expect([line('a', 'pmPeak'), line('b', 'pmPeak')]).toEqual(['3 trips from 3–7 PM', '3 trips from 3–7 PM']);
    // Without the saved hours the stop kept its number: what the card did before.
    expect(line('b', 'midday', { ...file, edges: {}, threeBuses: undefined })).toBe(120);
  }, 60_000);

  // Built December 30, 2026 from TARTA's timetable: the item's own example, a stop with no times of its own in the stop-times file.
  it('TARTA 10 at Superior & Elm (3665), Saturday 3\u20137 PM', () => {
    const built = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/tarta-10-saturday-6924.json'), 'utf8')) as { features: Array<{ properties: Record<string, any> }>; edges: AgencyStopEdges };
    const line = (saved: AgencyStopEdges) => {
      const rows = attachStopEdges(built.features, saved, ['3665']);
      const [row] = buildStopRoutes({ siblingIdsByAgency: { tarta: new Set(['3665']) }, routesByAgency: { tarta: new Set(['1000']) }, layers: { tarta: { type: 'FeatureCollection', features: rows } } as never, day: 'Saturday', period: 'pmPeak', branchReadings: true })[0].branches;
      return stopRowHeadway(row, 'pmPeak') ?? plain(row.tripsText);
    };
    expect(line(built.edges)).toBe('3 trips from 3\u20137 PM');
    expect(line({ ...built.edges, threeBuses: undefined })).toBe(90);
    // What a live gap is judged against stays.
    const gap = (saved: AgencyStopEdges) => stopRouteDirectionGap(buildStopRoutes({ siblingIdsByAgency: { tarta: new Set(['3665']) }, routesByAgency: { tarta: new Set(['1000']) }, layers: { tarta: { type: 'FeatureCollection', features: attachStopEdges(built.features, saved, ['3665']) } } as never, day: 'Saturday', period: 'pmPeak', branchReadings: true })[0].branches, 'pmPeak');
    expect([gap(built.edges), gap({ ...built.edges, threeBuses: undefined })]).toEqual([90, 90]);
  });
});
