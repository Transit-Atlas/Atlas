import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endStopDepartureList, rowTripFirstDepartures, withPeriods } from '../rowPeriodValues';
import { processGtfsBuffer } from '../process-core';
import { computePeriodHeadways, computePeriodMaxGaps } from '../headway/periods';

// CIV-4465: an end stop's trips count in the period they left their first stop in (MTA QM20 at E 57 St/Lexington Av,
// #2253: AM-rush trips arriving after 9:00 read as midday). AM peak ends and midday starts at 9:00 (540).
const st = (trip_id: string, stop_id: string, stop_sequence: number, departure_time: string, arrival_time = departure_time) =>
  ({ trip_id, stop_id, stop_sequence: String(stop_sequence), departure_time, arrival_time });

describe('endStopDepartureList', () => {
  it('puts each trip at its own first-stop departure when one arrives in another period than it left in', () => {
    const firstDeps = new Map([[553, [480]], [593, [515]], [700, [640]]]);
    // 553 (9:13) left at 480 (8:00): it touches AM peak and midday; the others stay in their period.
    expect(endStopDepartureList(firstDeps, [553, 593, 700])).toEqual({ list: [480, 515, 640], touched: new Set(['amPeak', 'midday']) });
  });
  it('leaves the list as it is when every trip arrives in the period it left in', () => {
    expect(endStopDepartureList(new Map([[700, [640]], [760, [700]]]), [700, 760])).toBeNull();
    expect(endStopDepartureList(undefined, [553])).toBeNull();
  });
  it('gives trips at the same minute their own departures', () => {
    expect(endStopDepartureList(new Map([[553, [470, 480]], [600, [530]]]), [553, 553, 600])?.list).toEqual([470, 480, 530]);
  });
  it('moves the whole list or none of it: a time with no row trip behind it keeps every time on one clock', () => {
    expect(endStopDepartureList(new Map([[553, [480]]]), [553, 600])).toBeNull();
    expect(endStopDepartureList(new Map([[553, [480]]]), [553, 553])).toBeNull();
  });
});

describe('withPeriods (v4)', () => {
  it('reads only the touched periods from the moved list, and returns the end-stop reading itself when nothing moved', () => {
    const asIs = { amPeak: 10, midday: 20, evening: 30 };
    expect(withPeriods(asIs, undefined, undefined)).toBe(asIs);
    expect(withPeriods(asIs, { amPeak: 8, midday: 25, evening: 99 }, new Set([]))).toBe(asIs);
    expect(withPeriods(asIs, { amPeak: 8, midday: 25, evening: 99 }, new Set(['amPeak', 'midday'] as const))).toEqual({ amPeak: 8, midday: 25, evening: 30 });
    expect(withPeriods(asIs, { midday: 25 }, new Set(['amPeak'] as const))).toEqual({ midday: 20, evening: 30 });
  });
});

describe('a long route with no trip crossing a period stays as the end stop reads it (v4)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-21T08:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
  async function feed(): Promise<Buffer> {
    const zip = new JSZip();
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/Chicago\n');
    zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nL,9,Long,3\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\nS,Start,30.2,-97.8\nM,Middle,30.3,-97.7\nE,End,30.4,-97.6\n');
    zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,30.2,-97.8,1\nsh,30.3,-97.7,2\nsh,30.4,-97.6,3\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20301231\n');
    const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
    const times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
    // 70-minute trips every 15 that leave and arrive inside midday (9:30 to 15:00): none crosses a period.
    for (let m = 570; m + 70 < 900; m += 15) {
      trips.push(`L,wk,L${m},To End,0,sh`);
      [['S', m], ['M', m + 35], ['E', m + 70]].forEach(([stop, t], i) => times.push(`L${m},${clock(t as number)},${clock(t as number)},${stop},${i + 1}`));
    }
    zip.file('trips.txt', trips.join('\n') + '\n');
    zip.file('stop_times.txt', times.join('\n') + '\n');
    return zip.generateAsync({ type: 'nodebuffer' });
  }
  it('reads the end stop\'s own list in every period, exactly as before', async () => {
    const result = await processGtfsBuffer(await feed(), undefined, { slug: 'test' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties).find((p: any) => p.stopId == null && p.routeId === 'L' && p.day === 'Weekday');
    const endTimes: number[] = [];
    for (let m = 570; m + 70 < 900; m += 15) endTimes.push(m + 70);
    const want = computePeriodHeadways(endTimes);
    for (const pk of Object.keys(want) as (keyof typeof want)[]) expect(row.headwayByPeriod[pk] ?? null, pk).toBe(want[pk] ?? null);
    expect(row.headwayByPeriod.midday).toBe(15);
    const gaps = computePeriodMaxGaps(endTimes);
    expect(row.maxGapByPeriod?.midday ?? null).toBe(gaps.midday ?? null);
  });
});

describe('rowTripFirstDepartures', () => {
  const stopTimes = [
    // A ends at E; B runs through E to F (LA Metro 2: pass-through trips move too).
    st('A', 'S', 1, '08:30:00'), st('A', 'E', 2, '09:10:00'),
    st('B', 'S', 1, '08:40:00'), st('B', 'E', 2, '09:20:00', '09:18:00'), st('B', 'F', 3, '09:40:00'),
    // C is another route's trip reaching E at A's minute (NJT 192X, Pace 395): not in the row's trips, never read.
    st('C', 'Q', 1, '06:00:00'), st('C', 'E', 2, '09:10:00'),
    // D calls at E's child platform E1.
    st('D', 'S', 1, '08:50:00'), st('D', 'E1', 2, '09:30:00'),
  ];
  const idx = new Map<string, number[]>();
  stopTimes.forEach((r, i) => idx.set(r.trip_id, [...(idx.get(r.trip_id) ?? []), i]));
  const first = new Map([['A', 510], ['B', 520], ['C', 360], ['D', 530]]);
  const read = (tripIds: string[], chained = new Map<string, boolean>()) => rowTripFirstDepartures({
    tripIds, stopId: 'E', stopTimes, stopTimeIdxByTrip: idx, parentOf: id => (id === 'E1' ? 'E' : undefined),
    firstDepartureByTripId: first, chainedTripEnds: chained,
  });

  it('reads only the row\'s own trips, each by its departure time at the stop, ending there or running on', () => {
    expect([...read(['A', 'B', 'D'])]).toEqual([[550, [510]], [560, [520]], [570, [530]]]);
  });
  it('never lends another route\'s departure at the same minute', () => {
    expect(read(['A']).get(550)).toEqual([510]);
    expect(read(['A', 'C']).get(550)).toEqual([360, 510]);
  });
  it('skips a chained trip\'s end, which the headsign list leaves out', () => {
    expect(read(['A'], new Map([['A|E|2', true]])).size).toBe(0);
  });
});

describe('QM20 only: a part of the day the agency names counts buses by first-stop departure (firstStopPeriods)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-21T08:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
  // An express route: AM-peak buses every 10 leave 7:00-8:50 and take 80 minutes, so most reach the end in midday;
  // midday buses leave every 60 from 10:00.
  const departures = [...Array.from({ length: 12 }, (_, i) => 420 + 10 * i), 600, 660, 720, 780, 840];
  async function feed(): Promise<Buffer> {
    const zip = new JSZip();
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/New_York\n');
    zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nQ,QM20,Express,3\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\nS,Queens,40.78,-73.78\nM,Middle,40.76,-73.88\nE,Manhattan,40.76,-73.97\n');
    zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,40.78,-73.78,1\nsh,40.76,-73.88,2\nsh,40.76,-73.97,3\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20301231\n');
    const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
    const times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
    for (const m of departures) {
      trips.push(`Q,wk,Q${m},Manhattan,0,sh`);
      [['S', m], ['M', m + 40], ['E', m + 80]].forEach(([stop, t], i) => times.push(`Q${m},${clock(t as number)},${clock(t as number)},${stop},${i + 1}`));
    }
    zip.file('trips.txt', trips.join('\n') + '\n');
    zip.file('stop_times.txt', times.join('\n') + '\n');
    return zip.generateAsync({ type: 'nodebuffer' });
  }
  const row = async (named: boolean) => {
    const options = { slug: 'test', ...(named ? { firstStopPeriods: [{ routeShortName: 'QM20', periods: ['midday' as const], reason: 'test', issue: 'CIV-4465', date: '2026-12-08' }] } : {}) };
    const result = await processGtfsBuffer(await feed(), undefined, options);
    return JSON.parse(result.geojson).features.map((f: any) => f.properties).find((p: any) => p.stopId == null && p.routeId === 'Q' && p.day === 'Weekday');
  };
  it('midday reads the buses that leave in midday (every 60), not the AM-peak buses arriving then', async () => {
    const [named, plain] = [await row(true), await row(false)];
    expect(named.headwayByPeriod.midday).toBe(computePeriodHeadways(departures).midday);
    expect(named.headwayByPeriod.midday).toBe(60);
    expect(plain.headwayByPeriod.midday ?? 0).toBeLessThan(60);
  });
  it('every other part of the day, and every route the agency doesn\'t name, reads the end stop as before', async () => {
    const [named, plain] = [await row(true), await row(false)];
    const want = computePeriodHeadways(departures.map(m => m + 80));
    for (const pk of Object.keys({ ...want, ...plain.headwayByPeriod, ...named.headwayByPeriod }) as (keyof typeof want)[]) if (pk !== 'midday') expect(named.headwayByPeriod[pk] ?? null, pk).toBe(plain.headwayByPeriod[pk] ?? null);
    expect(plain.headwayByPeriod.midday ?? null).toBe(want.midday ?? null);
  });
});
