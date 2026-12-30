/**
 * CIV-4820: a route direction whose every day runs single trips (#720 keeps them as one-off rows), with one 9:30 PM trip on two
 * weekdays (Codiac 81 toward 1110 Main): the weekday row counts its trip, 1 trip in the 21 hour, as its first and last trip say.
 * It read 0 trips beside a 9:30 PM first and last trip because a partial-weekday row keeps no timetable.
 */
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';

const csv = (rows: string[][]) => rows.map(r => r.join(',')).join('\n');

async function feed(weekdayTrips: Array<[service: 'mon' | 'tue' | 'late' | 'wedfri', startMin: number]> = [['late', 21 * 60 + 30]]): Promise<Buffer> {
  const zip = new JSZip();
  const stops = ['a', 'b', 'c'];
  const trips: string[][] = [['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id']];
  const times: string[][] = [['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence']];
  const add = (id: string, service: string, startMin: number) => {
    trips.push(['81', service, id, '1110 Main', '0']);
    stops.forEach((s, i) => {
      const m = startMin + i * 5;
      const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
      times.push([id, t, t, s, String(i + 1)]);
    });
  };
  weekdayTrips.forEach(([service, start], i) => add(`wd${i}`, service, start));
  add('sat0', 'sat', 12 * 60);
  const day = (on: string[]) => ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => (on.includes(d) ? '1' : '0'));
  zip.file('agency.txt', csv([['agency_id', 'agency_name', 'agency_url', 'agency_timezone'], ['1', 'Test', 'http://x.test', 'America/Halifax']]));
  zip.file('routes.txt', csv([['route_id', 'route_short_name', 'route_long_name', 'route_type'], ['81', '81', 'Eighty-one', '3']]));
  zip.file('trips.txt', csv(trips));
  zip.file('stop_times.txt', csv(times));
  zip.file('stops.txt', csv([['stop_id', 'stop_name', 'stop_lat', 'stop_lon'], ...stops.map((s, i) => [s, s, String(46.09 + i * 0.01), '-64.78'])]));
  zip.file('calendar.txt', csv([
    ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'],
    ['mon', ...day(['monday']), '20260101', '20261231'],
    ['tue', ...day(['tuesday']), '20260101', '20261231'],
    ['late', ...day(['monday', 'tuesday']), '20260101', '20261231'],
    ['wedfri', ...day(['wednesday', 'thursday', 'friday']), '20260101', '20261231'],
    ['sat', ...day(['saturday']), '20260101', '20261231'],
  ]));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('a partial-weekday row of one trip counts it (CIV-4820)', () => {
  it('counts its own trip: 1 trip, in the 21 hour, matching its first and last trip', async () => {
    const result = await processGtfsBuffer(await feed(), undefined, { slug: 'codiac', serviceAnchor: '20260107' });
    const rows = (JSON.parse(result.geojson).features as Array<{ properties: any }>).map(f => f.properties).filter(p => p.stopId == null && p.routeShortName === '81');
    const weekday = rows.find(p => p.day === 'Weekday');
    expect(weekday).toBeDefined();
    expect(weekday.departuresInDay).toBe(1);
    expect(weekday.departuresByHour).toEqual({ 21: 1 });
    expect(weekday.departureSpan).toMatchObject({ first: 21 * 60 + 30, last: 21 * 60 + 30 });
    expect(rows.find(p => p.day === 'Saturday')?.departuresInDay).toBe(1);
  }, 60_000);
});

describe('a partial-weekday row of two or more trips counts them where its days agree', () => {
  const weekdayRow = async (trips: Parameters<typeof feed>[0]) => {
    const result = await processGtfsBuffer(await feed(trips), undefined, { slug: 'codiac', serviceAnchor: '20260107' });
    return (JSON.parse(result.geojson).features as Array<{ properties: any }>).map(f => f.properties)
      .find(p => p.stopId == null && p.routeShortName === '81' && p.day === 'Weekday');
  };

  it('publishes the hours and trip count, and still no headway, when both weekdays run the same hours', async () => {
    const row = await weekdayRow([['mon', 9 * 60], ['mon', 13 * 60], ['mon', 17 * 60], ['tue', 9 * 60 + 10], ['tue', 13 * 60], ['tue', 17 * 60]]);
    expect(row.departuresInDay).toBe(3);
    expect(row.departuresByHour).toEqual({ 9: 1, 13: 1, 17: 1 });
    expect(row.partialWeekdayServiceByPeriod.midday).toBe(true);
    expect(Object.values(row.headwayByPeriod ?? {}).every(v => v == null)).toBe(true);
  }, 60_000);

  // CIV-6822: grading reads 7 AM to 10 PM. RTC Quebec 530 leaves at 6:22, 7:17 and 7:39 AM, and ECAT 4865 at 8:35 and 10:10 PM.
  it('counts trips before 7 AM and after 10 PM beside the others', async () => {
    const both = (starts: number[]) => weekdayRow(starts.flatMap(m => [['mon', m], ['tue', m]] as Array<['mon' | 'tue', number]>));
    const early = await both([382, 437, 459]);
    expect(early.departuresByHour).toEqual({ 6: 1, 7: 2 });
    expect(early.departuresInDay).toBe(3);
    expect(early.departureSpan).toMatchObject({ first: 382, last: 459 });
    const late = await both([20 * 60 + 35, 22 * 60 + 10]);
    expect(late.departuresByHour).toEqual({ 20: 1, 22: 1 });
    expect(Object.values(late.headwayByPeriod ?? {}).every(v => v == null)).toBe(true);
  }, 60_000);

  it('publishes none when the weekdays run different hours, so one day never names the other\'s', async () => {
    const row = await weekdayRow([['mon', 9 * 60], ['mon', 10 * 60], ['tue', 13 * 60], ['tue', 14 * 60]]);
    expect(row.departuresByHour).toEqual({});
    expect(row.departuresInDay).toBe(0);
  }, 60_000);

  // CIV-6822: stops are 5 minutes apart. From 2:56 PM it leaves b at 3:01 PM; from 2:52 PM only its last stop is after 3 PM.
  it('names the period an earlier trip still leaves stops in, not one it only arrives in', async () => {
    const running = await weekdayRow([['mon', 14 * 60 + 56], ['tue', 14 * 60 + 56]]);
    expect(running.partialWeekdayServiceByPeriod).toMatchObject({ midday: true, pmPeak: false });
    expect(running.partialWeekdayLeavesInPeriods).toEqual(['pmPeak']);
    const arriving = await weekdayRow([['mon', 14 * 60 + 52], ['tue', 14 * 60 + 52]]);
    expect(arriving.partialWeekdayLeavesInPeriods).toBeUndefined();
  }, 60_000);

  // CyRide A runs Fridays only, every 20 min with 30 before its last bus: its card gave trips, and still said its frequency allows a longer wait.
  it('keeps no first-or-last-trip allowance, as it has no frequency; the same trips on every weekday do', async () => {
    const starts = [...Array.from({ length: 17 }, (_, i) => 600 + i * 20), 950], on = (days: Array<'mon' | 'tue' | 'wedfri'>) => weekdayRow(starts.flatMap(m => days.map(d => [d, m] as [typeof d, number])));
    expect((await on(['mon', 'tue', 'wedfri'])).edgeGapAllowance).toBe('closing');
    const row = await on(['mon', 'tue']);
    expect(row.departuresInDay).toBe(18);
    expect(row.edgeGapAllowance).toBeUndefined();
  }, 60_000);

  it('reads every weekday it runs, and past midnight', async () => {
    const row = await weekdayRow([['mon', 9 * 60], ['tue', 25 * 60 + 56]]);
    expect(row.partialWeekdayServiceByPeriod).toMatchObject({ midday: true, late: true, overnight: false });
    expect(row.partialWeekdayLeavesInPeriods).toEqual(['overnight']);
  }, 60_000);

  it('reads a school route with one trip every weekday too (RTS 350: 2:40 to 3:19 PM)', async () => {
    const row = await weekdayRow([['mon', 14 * 60 + 56], ['tue', 14 * 60 + 56], ['wedfri', 14 * 60 + 56]]);
    expect(row.partialWeekdayLeavesInPeriods).toEqual(['pmPeak']);
  }, 60_000);
});
