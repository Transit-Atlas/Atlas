import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { pooledBayValues, splitBayGroups, withBayPeriods } from '../bayPooling';

// CIV-4675: a last stop split across the bays of one station. TTC 66 to Old Mill: its buses alternate between Old Mill
// Station Bus Bay 2 and Bus Bay 3 (both children of Old Mill), so each bay alone saw every other bus.
// Synthetic: route 66 runs P-Q, then ends alternately at bay B2 or B3 of station OM, a bus every 12 (each bay every 24).
// As in TTC's feed, each bay has its own shape (so the platform remap, CIV-226, leaves them apart) and the bays take boardings in stop_times (pickup_type 0); the row's trips only arrive there.

const RUN = new Date('2026-10-21T08:00:00');
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

async function feed(withParent: boolean): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/Toronto\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nR66,66,Prince Edward,3\n');
  const coord: Record<string, [number, number]> = { P: [43.60, -79.40], Q: [43.62, -79.45], B2: [43.6500, -79.4950], B3: [43.6500, -79.4930], OM: [43.6500, -79.4940] };
  const stops = ['stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station'];
  stops.push(`P,Start,${coord.P[0]},${coord.P[1]},0,`, `Q,Before,${coord.Q[0]},${coord.Q[1]},0,`);
  if (withParent) stops.push(`OM,Old Mill,${coord.OM[0]},${coord.OM[1]},1,`);
  stops.push(`B2,Old Mill Station Bus Bay 2,${coord.B2[0]},${coord.B2[1]},0,${withParent ? 'OM' : ''}`);
  stops.push(`B3,Old Mill Station Bus Bay 3,${coord.B3[0]},${coord.B3[1]},0,${withParent ? 'OM' : ''}`);
  zip.file('stops.txt', stops.join('\n') + '\n');
  const shapes = ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence'];
  for (const bay of ['B2', 'B3'] as const) (['P', 'Q', bay] as const).forEach((s, i) => shapes.push(`sh${bay},${coord[s][0]},${coord[s][1]},${i + 1}`));
  zip.file('shapes.txt', shapes.join('\n') + '\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20301231\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
  const times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type'];
  let n = 0;
  for (let m = 360; m < 1380; m += 12, n++) {
    const id = `t${m}`, bay = n % 2 === 0 ? 'B2' : 'B3';
    trips.push(`R66,wk,${id},Old Mill Station,0,sh${bay}`);
    times.push(`${id},${clock(m)},${clock(m)},P,1,0,0`, `${id},${clock(m + 10)},${clock(m + 10)},Q,2,0,0`, `${id},${clock(m + 12)},${clock(m + 12)},${bay},3,0,0`);
  }
  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', times.join('\n') + '\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}

type Props = Record<string, any>;
const row = async (withParent: boolean): Promise<Props> => {
  const result = await processGtfsBuffer(await feed(withParent), undefined, { slug: 'test' });
  return JSON.parse(result.geojson).features.map((f: any) => f.properties)
    .find((p: Props) => p.stopId == null && p.routeId === 'R66' && p.day === 'Weekday');
};

describe('a last stop split across the bays of one station reads every bus that reaches it (CIV-4675)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: RUN }); });
  afterEach(() => { vi.useRealTimers(); });

  it('TTC 66 at Old Mill: both bays read every 12, the station\'s, not every 24 each', async () => {
    const r = await row(true);
    for (const bay of ['B2', 'B3'].filter(b => r.stopHeadways?.[b] != null)) {
      expect(r.stopHeadways[bay], bay).toBe(12);
      expect(r.stopPeriodHeadways[bay].midday, bay).toBe(12);
    }
    expect(['B2', 'B3'].some(b => r.stopHeadways?.[b] != null)).toBe(true);
    expect(r.stopHeadways.Q).toBe(12);
  });

  it('without a parent station in the feed nothing pools: each bay reads its own buses as before', async () => {
    const r = await row(false);
    for (const bay of ['B2', 'B3'].filter(b => r.stopHeadways?.[b] != null)) expect(r.stopHeadways[bay], bay).toBe(24);
  });

  it('the route figures never read the pooled bays', async () => {
    const [pooled, plain] = [await row(true), await row(false)];
    expect(pooled.headway).toBe(plain.headway);
    expect(pooled.headwayByPeriod).toEqual(plain.headwayByPeriod);
    expect(pooled.tier).toBe(plain.tier);
  });
});

describe('bayPooling helpers', () => {
  const parents = new Map([['B2', 'OM'], ['B3', 'OM'], ['X1', 'XS'], ['Y1', 'YS'], ['Y2', 'YS']]);
  it('groups the row\'s arrive-only bays with the destination\'s other bays of the same station', () => {
    expect([...splitBayGroups(['B2', 'X1'], parents, ['B3', 'Y1', 'Y2'])]).toEqual([['B2', ['B2', 'B3']]]);
    expect([...splitBayGroups(['B2'], parents, [])]).toEqual([]);
  });
  it('reads each bay from the arrivals at every bay of its station', () => {
    const lists: Record<string, number[]> = { B2: [600, 624], B3: [612, 636] };
    const seen: number[][] = [];
    const out = pooledBayValues(['B2'], parents, ['B3'], s => lists[s], t => { seen.push(t); return { hw: 12 }; });
    expect(seen).toEqual([[600, 612, 624, 636]]);
    expect(out.get('B2')).toEqual({ hw: 12 });
    expect(out.has('B3')).toBe(false);
  });
  it('replaces a period\'s value with a shorter one, never empties or lengthens one', () => {
    expect(withBayPeriods({ midday: 24, late: 30 }, { midday: 12, late: null })).toEqual({ midday: 12, late: 30 });
    expect(withBayPeriods({ midday: 24 }, undefined)).toEqual({ midday: 24 });
    expect(withBayPeriods({ midday: 10, late: 30 }, { midday: 12, evening: 20 })).toEqual({ midday: 10, late: 30, evening: 20 });
  });
});
