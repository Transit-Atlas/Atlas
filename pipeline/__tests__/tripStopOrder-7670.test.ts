/**
 * CIV-7670: a trip whose stops the file lists out of order is read in stop_sequence order. Yuma's 5 leaves 3rd Street and Gila at 9:25 AM
 * and is back at 10:17 AM; its file lists the return first, and the stop's departure read 10:17.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { GtfsStopTime } from '../../types/gtfs';
import { parseGtfsZip } from '../parseGtfs';
import { processGtfsBuffer } from '../process-core';
import { buildStopRoutes, stopOwnEdgeText } from '../../shared/stopRoutes';
import { readsOwnLateStart } from '../lateStartStops';
import { stationCallsBySign } from '../stationCallBySign';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { orderTripStops } from '../tripStopOrder';

const row = (trip_id: string, stop_id: string, stop_sequence: string): GtfsStopTime => ({ trip_id, stop_id, stop_sequence, arrival_time: '', departure_time: '' });
const read = (rows: GtfsStopTime[]) => rows.map(r => `${r.trip_id}${r.stop_id}${r.stop_sequence}`);

describe('orderTripStops', () => {
  it('orders a trip as numbers, in the places its rows held, and leaves the others alone', () => {
    const rows = [row('a', 'x', '10'), row('b', 'x', '1'), row('a', 'y', '9'), row('a', 'x', '1'), row('b', 'y', '2')];
    const others = [rows[1], rows[4]];
    expect(orderTripStops(rows)).toBe(1);
    expect(read(rows)).toEqual(['ax1', 'bx1', 'ay9', 'ax10', 'by2']);
    expect([rows[1], rows[4]]).toEqual(others);
  });

  it('moves nothing in a file written in order, even with trips mixed together', () => {
    const rows = [row('a', 'x', '1'), row('b', 'x', '5'), row('a', 'y', '2'), row('b', 'y', '6'), row('a', 'z', '2')];
    const before = [...rows];
    expect(orderTripStops(rows)).toBe(0);
    expect(rows.every((r, i) => r === before[i])).toBe(true);
  });

  it('keeps the file order of a trip with a blank or unreadable sequence', () => {
    const rows = [row('a', 'x', '3'), row('a', 'y', ''), row('a', 'z', '1')];
    expect(orderTripStops(rows)).toBe(0);
    expect(read(rows)).toEqual(['ax3', 'ay', 'az1']);
  });
});

describe('stationCallsBySign', () => {
  const parentOf = new Map([['mid-in', 'mid'], ['mid-out', 'mid'], ['end-in', 'end'], ['end-out', 'end']]);
  const call = (stop_id: string, stop_sequence: string, stop_headsign?: string, pickup_type = '0') => ({ ...row('t', stop_id, stop_sequence), departure_time: '08:00:00', stop_headsign, pickup_type });
  const signed = (midOut = call('mid-out', '4', 'Pink End')) => [call('end-in', '1', 'Loop'), call('mid-in', '2', 'Loop'), call('downtown', '3', 'Pink End'), midOut, call('end-out', '5', 'Pink End')];
  it("counts a station's call under the sign the train ends with, and never its arrival at the end (Pink to 54th/Cermak at California)", () =>
    expect([...stationCallsBySign(signed(), parentOf)]).toEqual([['mid', '4']]));
  it('keeps the first call where the second takes no riders, or the signs are blank or the same', () => {
    expect(stationCallsBySign(signed(call('mid-out', '4', 'Pink End', '1')), parentOf).size).toBe(0);
    expect(stationCallsBySign(signed().map(r => ({ ...r, stop_headsign: '' })), parentOf).size).toBe(0);
    expect(stationCallsBySign(signed().map(r => ({ ...r, stop_headsign: 'Circle' })), parentOf).size).toBe(0);
  });
});

/** The fixture as its agency wrote it, or with stop_times.txt sorted by trip and stop_sequence. */
async function feed(name: string, sorted = false): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name), zip = new JSZip();
  for (const file of readdirSync(dir)) {
    let text = readFileSync(resolve(dir, file), 'utf8');
    if (sorted && file === 'stop_times.txt') {
      const [head, ...rows] = text.trim().split('\n');
      const seq = head.split(',').indexOf('stop_sequence'), trip = head.split(',').indexOf('trip_id');
      const first = new Map<string, number>();
      rows.forEach((r, i) => { const t = r.split(',')[trip]; if (!first.has(t)) first.set(t, i); });
      rows.sort((a, b) => first.get(a.split(',')[trip])! - first.get(b.split(',')[trip])! || Number(a.split(',')[seq]) - Number(b.split(',')[seq]));
      text = [head, ...rows].join('\n');
    }
    zip.file(file, text);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

const visits = async (name: string, trip: string, stops: string[]) => {
  const buf = await feed(name);
  const { stopTimes } = await parseGtfsZip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  return stopTimes.filter(st => st.trip_id === trip && stops.includes(st.stop_id)).map(st => st.departure_time.slice(0, 5));
};

describe('real files that list trips out of order (CIV-7670)', () => {
  it("reads Yuma's 5 leaving stop 36 at 9:25 AM, before it comes back at 10:17", async () =>
    expect(await visits('ycat-5-out-of-order', '213', ['36'])).toEqual(['09:25', '10:17']));

  it('reads the Orange Line train leaving Midway at 8:58 AM, before it comes back at 9:57', async () =>
    expect(await visits('cta-orange-midway', '92275547285', ['30181', '30182'])).toEqual(['08:58', '09:57']));

  it("reads TheBus 40 at Kapolei by its first call there, 11:39 AM", async () => {
    const times = await visits('thebus-40-kapolei', '5366830', ['4416']);
    expect(times).toEqual([...times].sort());
    expect(times.length).toBeGreaterThan(1);
  });

  it.each([['ycat-5-out-of-order', 'ycat'], ['cta-orange-midway', 'cta'], ['thebus-40-kapolei', 'thebus']])('builds %s the same as its file sorted by stop_sequence', async (name, slug) => {
    const build = async (sorted: boolean) => JSON.parse((await processGtfsBuffer(await feed(name, sorted), undefined, { slug, referenceDate: slug === 'thebus' ? '20261111' : '20261118' })).geojson);
    expect(await build(false)).toEqual(await build(true));
  }, 60_000);

  it("keeps Yuma's 5 its one bus at stop 509 from 7 to 8 AM, and its last bus at the stops every bus serves", async () => {
    process.env.ATLAS_BRANCH_READINGS = '1';
    try {
      const { geojson } = await processGtfsBuffer(await feed('ycat-5-out-of-order'), undefined, { slug: 'ycat', referenceDate: '20261118' });
      const row = (JSON.parse(geojson).features as { properties: Record<string, unknown> }[]).map(f => f.properties).find(p => p.stopId == null && p.day === 'Weekday')!;
      const words = (stop: string, period: string, day = 'Weekday') => buildStopRoutes({ siblingIdsByAgency: { ycat: new Set([stop]) }, routesByAgency: { ycat: new Set([row.routeId as string]) }, layers: { ycat: JSON.parse(geojson) }, day, period } as never)
        .flatMap(r => r.branches).map(b => (b.periodText ?? b.tripsText)?.replace(/\u2060/g, '').replace(/\s/g, ' '));
      expect(words('509', 'amPeak')).toEqual(['1 trip from 7–8 AM']);
      expect(words('509', 'pmPeak', 'Saturday')).toEqual(['1 trip from 3–4 PM']);
      expect(words('383', 'pmPeak')).toEqual(['every 60 min until 5:37 PM']);
      expect(words('42', 'pmPeak')).toEqual(['every 60 min until 5:30 PM']);
    } finally { delete process.env.ATLAS_BRANCH_READINGS; }
  }, 60_000);

  it('keeps both Midway lines at every 8 minutes', async () => {
    const { geojson } = await processGtfsBuffer(await feed('cta-orange-midway'), undefined, { slug: 'cta', referenceDate: '20261118' });
    const at = (JSON.parse(geojson).features as { properties: Record<string, unknown> }[]).map(f => f.properties)
      .filter(p => p.stopId == null && p.day === 'Weekday' && p.headsign === 'Midway').map(p => (p.stopPeriodHeadways as Record<string, unknown> | undefined)?.['40930']).filter(Boolean);
    expect(at).toEqual([expect.objectContaining({ amPeak: 8, midday: 8 })]);
  }, 60_000);
});

describe("a station's call by sign that is the trip's second at that platform (CIV-7670)", () => {
  // Out to the loop by platform A, round it by B, back out by B again: the call that counts is B's second.
  const zipOf = async () => {
    const calls = [['x', 0, 'Loop'], ['a', 5, 'Loop'], ['b', 8, 'Loop'], ['y', 15, 'Loop'], ['b', 25, 'Out'], ['z', 35, 'Out']] as const;
    const at = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:00`;
    const zip = new JSZip();
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\n1,T,http://t.example,America/Chicago\n');
    zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\nR,1,R,,1\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,0,0,20261001,20270101\n');
    zip.file('stops.txt', ['stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station', 'x,X,41.80,-87.60,0,', 'P,Station,41.82,-87.60,1,', 'a,Station,41.82,-87.60,0,P', 'b,Station,41.82,-87.601,0,P', 'y,Y,41.86,-87.60,0,', 'z,Z,41.78,-87.62,0,'].join('\n'));
    const starts = Array.from({ length: 40 }, (_, i) => 360 + i * 15);
    zip.file('trips.txt', ['route_id,service_id,trip_id,trip_headsign,direction_id', ...starts.map((_, i) => `R,S,t${i},Out,0`)].join('\n'));
    zip.file('stop_times.txt', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,stop_headsign', ...starts.flatMap((s, i) => calls.map(([stop, m, sign], n) => `t${i},${at(s + m)},${at(s + m)},${stop},${n + 1},${sign}`))].join('\n'));
    return zip.generateAsync({ type: 'nodebuffer' });
  };

  it('still counts every train at the station', async () => {
    const { geojson } = await processGtfsBuffer(await zipOf(), undefined, { slug: 'x', referenceDate: '20261118' });
    const line = (JSON.parse(geojson).features as { properties: Record<string, unknown> }[]).map(f => f.properties).find(p => p.stopId == null && p.day === 'Weekday')!;
    expect((line.stopPeriodHeadways as Record<string, Record<string, number>>).P?.midday).toBe(15);
  }, 60_000);

  it('never picks a call with no time', () => {
    const at = (stop_id: string, seq: string, stop_headsign: string, time: string) => ({ ...row('t', stop_id, seq), stop_headsign, departure_time: time }) as GtfsStopTime;
    const calls = (time: string) => stationCallsBySign([at('a', '1', 'Loop', '08:00:00'), at('b', '2', 'Out', time), at('z', '3', 'Out', '08:20:00')], new Map([['a', 'P'], ['b', 'P']]));
    expect(calls('08:10:00')).toEqual(new Map([['P', '2']]));
    expect(calls('')).toEqual(new Map());
  });
});

it("gives Yuma's 4 at stop 79 its own start, 4:32 PM, and no other period or stop a new time (CIV-7670)", () => {
  const hourly = (first: number) => Array.from({ length: 12 }, (_, i) => first + i * 60);
  const at412 = hourly(445), at79 = hourly(452).filter(m => m !== 752 && m !== 932), at207 = hourly(449);
  const read = (named: boolean) => stopPeriodEdges(new Map([['412', at412], ['79', at79], ['207', at207]]), '412', ownEdgesAtStop(at412), ['412', '79', '207'], false, stop => named && readsOwnLateStart('ycat', '4', 0, 'Weekday', stop));
  const words = (named: boolean, stop: string) => (['amPeak', 'midday', 'pmPeak', 'evening'] as const).map(k => stopOwnEdgeText({ stopPeriodEdges: read(named) ?? undefined } as never, stop, k));
  expect(words(true, '79')).toEqual([undefined, undefined, 'every 60 min from 4:32 PM', undefined]);
  expect(words(false, '79')).toEqual([undefined, undefined, undefined, undefined]);
  expect(words(true, '207')).toEqual([undefined, undefined, undefined, undefined]);
});
