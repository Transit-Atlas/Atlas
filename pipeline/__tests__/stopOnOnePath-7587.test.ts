/**
 * CIV-7587: a route changes path partway through the day and one row reads both paths together (CIV-6520). A stop only the first
 * path serves still names its own last bus. Lexington 1 at stop 1630, weekday midday: buses leave every 35 minutes from 9:17 AM to
 * 12:12 PM and the later path never comes there, yet the stop card read a bare "every 35".
 */
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildStopRoutes } from '../../shared/stopRoutes';
import { processGtfsBuffer } from '../process-core';

const RUN = new Date('2026-12-09T08:00:00');
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
const ids = (prefix: string) => Array.from({ length: 6 }, (_, i) => `${prefix}${i}`);
const [start, first, second, end] = [ids('a'), ids('m'), ids('l'), ids('b')];
const AT = new Map<string, [number, number]>([
  ...start.map((id, i) => [id, [38, -84.5 + i * 0.01]] as const), ...first.map((id, i) => [id, [38, -84.44 + i * 0.01]] as const),
  ...second.map((id, i) => [id, [38.03, -84.44 + i * 0.01]] as const), ...end.map((id, i) => [id, [38, -84.38 + i * 0.01]] as const),
].map(([id, at]) => [id, [...at] as [number, number]]));

/** Minutes a bus takes to m5, so the last early bus leaves it at 12:12 PM. */
const TO_1630 = 11;
async function feed(lastLate = 1260): Promise<Buffer> {
  const zip = new JSZip(), paths = { early: [...start, ...first, ...end], late: [...start, ...second, ...end] };
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/New_York\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nR,1,Route,3\n');
  zip.file('stops.txt', ['stop_id,stop_name,stop_lat,stop_lon', ...[...AT].map(([id, [lat, lon]]) => `${id},${id} stop,${lat},${lon}`)].join('\n') + '\n');
  zip.file('shapes.txt', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...Object.entries(paths).flatMap(([name, stops]) => stops.map((s, i) => `${name},${AT.get(s)!.join(',')},${i + 1}`))].join('\n') + '\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20301231\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'], times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  // The early path's last bus leaves m5 at 12:12 PM (732); the late path carries on every 35 to 9 PM.
  for (let m = 732 - TO_1630 - 35 * 10; m <= lastLate; m += 35) {
    const name = m <= 732 - TO_1630 ? 'early' : 'late';
    trips.push(`R,wk,T${m},Transit Center,0,${name}`);
    paths[name].forEach((s, k) => times.push(`T${m},${clock(m + k)},${clock(m + k)},${s},${k + 1}`));
  }
  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', times.join('\n') + '\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('a stop only one of a row\'s paths serves (CIV-7587)', () => {
  const saved = process.env.ATLAS_BRANCH_READINGS;
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: RUN }); process.env.ATLAS_BRANCH_READINGS = '1'; });
  afterEach(() => { vi.useRealTimers(); if (saved === undefined) delete process.env.ATLAS_BRANCH_READINGS; else process.env.ATLAS_BRANCH_READINGS = saved; });

  const cards = async (lastLate?: number) => {
    const collection = JSON.parse((await processGtfsBuffer(await feed(lastLate), undefined, {} as never)).geojson);
    const rows = collection.features.filter((f: any) => f.properties.stopId == null && f.properties.day === 'Weekday');
    return (stop: string, period: string) => buildStopRoutes({ siblingIdsByAgency: { t: new Set([stop]) }, routesByAgency: { t: new Set(['R']) },
      layers: { t: { type: 'FeatureCollection', features: rows.filter((f: any) => f.properties.stopHeadways?.[stop] != null) } }, day: 'Weekday', period, branchReadings: true } as never)
      .flatMap(r => r.branches).map(b => b.periodText?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') ?? `every ${b.rowHeadway}`);
  };

  // Oakville 10 toward Oakville GO at stop 1222, weekday PM peak: "until 5:58 PM", the other stops' last bus, where its own leaves at 5:48.
  it('names its own last bus where the row has an earlier end of its own too', async () => {
    const card = await cards(732 - TO_1630 + 35 * 3);
    expect(card('m5', 'midday')).toEqual(['every 35 min until 12:12 PM']);
    expect(card('b2', 'midday')).toEqual(['every 35 min until 2 PM']);
  });

  it('names its own last bus where the other path runs on, and the stops both paths serve read as before', async () => {
    const card = await cards();
    expect(card('m5', 'midday')).toEqual(['every 35 min until 12:12 PM']);
    for (const shared of ['a3', 'b2']) expect(card(shared, 'midday')).toEqual(['every 35']);
  });
});

describe('the stop card keeps a stop\'s own time over a reading of the paths together (CIV-7587)', () => {
  // Oakville 10 toward Oakville GO at stop 1222, weekday PM peak: 3:18 to 5:48 PM every 30; the paths together end at 5:58 at stop 730.
  const properties = (own: boolean) => ({
    routeId: '10', routeShortName: '10', agencySlug: 'oakville', day: 'Weekday', directionId: 0, headsign: 'Oakville GO', stretchRole: 'tail', stretchIndex: 0,
    stopOrder: ['1158', '1222', '730', '1212'], stopHeadways: { 1222: 30, 730: 30 }, stopPeriodHeadways: { 1222: { pmPeak: 30 }, 730: { pmPeak: 30 } },
    departuresByHour: { 15: 2, 16: 2, 17: 2 }, headwayByPeriod: { pmPeak: 30 }, headwayByPeriodSustained: { pmPeak: true },
    stopOwnDepartures: { 1222: { pmPeak: 6 }, 730: { pmPeak: 6 } }, stopOwnPeriodHeadways: { 1222: { pmPeak: 30 }, 730: { pmPeak: 30 } },
    rowMeasuringStopEdge: { pmPeak: { until: 1078, every: 30 } },
    stopPeriodEdges: { 1222: { pmPeak: [918, 1068, 6], ...(own ? { ownEdge: { pmPeak: { until: 1068, every: 30 } } } : {}) } },
    stretchMeta: { tails: [{ refStop: '730', stops: 3, trips: 14 }] },
    pieceReadings: { pieces: [{ kind: 'branch', index: 0, stopCount: 3, refStop: '730', stops: ['1158', '1222', '730'], periods: { pmPeak: { t: 'tail', v: 62, until: 1078, every: 30 } } }] },
  });
  const words = (stop: string, own = true) => buildStopRoutes({ siblingIdsByAgency: { oakville: new Set([stop]) }, routesByAgency: { oakville: new Set(['10']) },
    layers: { oakville: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: properties(own) }] } }, day: 'Weekday', period: 'pmPeak', branchReadings: true } as never)
    .flatMap(r => r.branches).map(b => b.periodText?.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));

  it('names 5:48 PM at the stop on one path and 5:58 PM where both paths pass', () => {
    expect(words('1222')).toEqual(['every 30 min until 5:48 PM']);
    expect(words('730')).toEqual(['every 30 min until 5:58 PM']);
  });

  it('a stop without its own edge reads the paths together, as before', () => {
    expect(words('1222', false)).toEqual(['every 30 min until 5:58 PM']);
  });
});
