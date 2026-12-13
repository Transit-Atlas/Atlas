import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { buildStopRoutes } from '../../shared/stopRoutes';

// #2271 (CIV-4429): a stop's per-destination rows counted a trip's visit at its own last stop as a departure. CapMetro
// "550 toward Lakeline Station" showed at Lakeline Station, built only from trips that end there: nobody can board them.
// The row lists such a stop in arriveOnlyStops, which only the stop card (buildStopRoutes) and the MCP read. The map's
// stop values (stopHeadways, stopPeriodHeadways, coverage) and dropOffOnlyStops stay as they were, so the overlay,
// headways and colours don't move (the first version blanked those values and the dry run moved 14k overlays).
//
// Fixture R: P-Q-T toward T and T-Q-P toward P, every 15. Fixture K: a true loop A-B-C-A, every 20: its last stop is its
// first, whose first visit is a departure, so A keeps its value. Fixture F: a frequencies.txt trip U-V every 10.

const RUN = new Date('2026-10-21T08:00:00');
const HEADER = 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date';
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

async function feed(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/Chicago\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nR,550,Line,3\nK,7,Loop,3\nF,9,Shuttle,3\n');
  const coord: Record<string, [number, number]> = {
    P: [30.200, -97.800], Q: [30.250, -97.790], T: [30.300, -97.780],
    A: [30.400, -97.700], B: [30.410, -97.680], C: [30.395, -97.670],
    U: [30.500, -97.600], V: [30.520, -97.590],
  };
  zip.file('stops.txt', ['stop_id,stop_name,stop_lat,stop_lon', ...Object.entries(coord).map(([id, [la, lo]]) => `${id},Stop ${id},${la},${lo}`)].join('\n') + '\n');
  const shapes = ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence'];
  const shape = (id: string, stops: string[]) => stops.forEach((s, i) => shapes.push(`${id},${coord[s][0]},${coord[s][1]},${i + 1}`));
  shape('shOut', ['P', 'Q', 'T']); shape('shIn', ['T', 'Q', 'P']); shape('shK', ['A', 'B', 'C', 'A']); shape('shF', ['U', 'V']);
  zip.file('shapes.txt', shapes.join('\n') + '\n');
  zip.file('calendar.txt', [HEADER, 'wk,1,1,1,1,1,0,0,20260101,20301231'].join('\n') + '\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
  const times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  const trip = (route: string, id: string, headsign: string, dir: number, shapeId: string, visits: Array<[string, number]>) => {
    trips.push(`${route},wk,${id},${headsign},${dir},${shapeId}`);
    visits.forEach(([stop, m], i) => times.push(`${id},${clock(m)},${clock(m)},${stop},${i + 1}`));
  };
  for (let m = 420; m < 1320; m += 15) {
    trip('R', `O${m}`, 'Lakeline Station', 0, 'shOut', [['P', m], ['Q', m + 8], ['T', m + 16]]);
    trip('R', `I${m}`, 'Downtown', 1, 'shIn', [['T', m + 3], ['Q', m + 11], ['P', m + 19]]);
  }
  for (let m = 420; m < 1320; m += 20) trip('K', `K${m}`, 'Loop', 0, 'shK', [['A', m], ['B', m + 5], ['C', m + 10], ['A', m + 16]]);
  trip('F', 'F1', 'Stop V', 0, 'shF', [['U', 420], ['V', 426]]);
  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', times.join('\n') + '\n');
  zip.file('frequencies.txt', 'trip_id,start_time,end_time,headway_secs,exact_times\nF1,07:00:00,22:00:00,600,1\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}

type Props = Record<string, any>;
const lines = (geojson: string): Props[] => JSON.parse(geojson).features.map((f: any) => f.properties).filter((p: Props) => p.stopId == null);

describe('a row lists the stops where its trips only arrive (#2271)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: RUN }); });
  afterEach(() => { vi.useRealTimers(); });

  it('a row whose trips all end at a stop lists it in arriveOnlyStops; its map values and route figures stay', async () => {
    const result = await processGtfsBuffer(await feed(), undefined, { slug: 'test' });
    const rows = lines(result.geojson).filter(p => p.day === 'Weekday');
    const toLakeline = rows.find(p => p.routeId === 'R' && p.headsign === 'Lakeline Station')!;
    expect(toLakeline.stopOrder).toContain('T');
    expect(toLakeline.arriveOnlyStops).toEqual(['T']);
    expect(toLakeline.dropOffOnlyStops ?? []).not.toContain('T');
    expect(toLakeline.stopHeadways.P).toBe(15);
    expect(toLakeline.stopHeadways.Q).toBe(15);
    expect(toLakeline.headway).toBe(15);
    expect(toLakeline.headwayByPeriod.midday).toBe(15);
    // The other direction starts at T: its departures there stay.
    const toDowntown = rows.find(p => p.routeId === 'R' && p.headsign === 'Downtown')!;
    expect(toDowntown.stopHeadways.T).toBe(15);
    expect(toDowntown.arriveOnlyStops).toEqual(['P']);
  });

  it('a true loop keeps its departure at the stop it starts and ends at', async () => {
    const result = await processGtfsBuffer(await feed(), undefined, { slug: 'test' });
    const loop = lines(result.geojson).find(p => p.routeId === 'K' && p.day === 'Weekday')!;
    expect(loop.stopHeadways.A).toBe(20);
    expect(loop.stopPeriodHeadways.A.midday).toBe(20);
    expect(loop.headway).toBe(20);
    expect(loop.arriveOnlyStops).toBeUndefined();
  });

  it('a frequencies.txt trip lists its last stop', async () => {
    const result = await processGtfsBuffer(await feed(), undefined, { slug: 'test' });
    const shuttle = lines(result.geojson).find(p => p.routeId === 'F' && p.day === 'Weekday')!;
    expect(shuttle.stopHeadways.U).toBe(10);
    expect(shuttle.arriveOnlyStops).toEqual(['V']);
    expect(shuttle.headway).toBe(10);
  });

  it("the stop card at the last stop lists only the destination that leaves from it, not the one whose trips end there", async () => {
    const result = await processGtfsBuffer(await feed(), undefined, { slug: 'test' });
    const fc = JSON.parse(result.geojson) as GeoJSON.FeatureCollection;
    const at = (stopId: string) => buildStopRoutes({ siblingIdsByAgency: { test: new Set([stopId]) }, routesByAgency: { test: new Set(['R']) }, layers: { test: fc }, day: 'Weekday', period: 'midday' as never })
      .flatMap(r => r.branches.map(b => b.headsign));
    expect(at('T')).toEqual(['Downtown']);
    expect(at('P')).toEqual(['Lakeline Station']);
    expect(at('Q').sort()).toEqual(['Downtown', 'Lakeline Station']);
  });
});
