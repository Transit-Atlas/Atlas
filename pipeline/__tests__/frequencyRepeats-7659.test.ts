import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { GtfsRoute } from '../../shared/gtfs-types';
import { loadConnectionFeed } from '../connectionTimetables';
import { parseGtfsZip } from '../parseGtfs';
import { computeRunningTimes } from '../runningTime';
import { serviceDays, stopToStopRuns } from '../stopToStop';
import { buildTimetable } from '../timetable';
import { tripRunsForDay } from '../vehiclesNeeded';
import { clemsonGoldFixtureZip, cueBusFixtureZip, hm, M_SCHEDULED, L_SCHEDULED, ugaFixtureZip } from './frequencyFixtures';

// CIV-7659: "every N minutes" rows can repeat buses the feed also gives another way. The map left those out; each reader behind Studio's trips, buses
// needed, trip times and stop-to-stop times counted them again (UGA H: 82 trips a weekday).

async function read(zip: JSZip) {
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  return { buf, gtfs: await parseGtfsZip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer) };
}

/** Every reader's weekday departures from a route's first stop, in minutes. */
async function weekdayStarts(zip: JSZip, routeId: string, first: string, last: string): Promise<Record<string, number[]>> {
  const { buf, gtfs } = await read(zip);
  const sorted = (minutes: number[]) => minutes.map(Math.round).sort((a, b) => a - b);
  const timetable = buildTimetable(gtfs), { byDay } = serviceDays(gtfs), monday = byDay.get('Monday')!;
  const connection = await loadConnectionFeed(buf), stop = new Set([first]);
  return {
    timetable: sorted(timetable.trips.filter(([route, , days]) => String(timetable.routes[route][0]) === routeId && (days & 1) === 1).map(trip => trip[3][1])),
    buses: sorted(tripRunsForDay({ trips: gtfs.trips, stopTimes: gtfs.stopTimes, frequencies: gtfs.frequencies }, monday).filter(run => run.routeId === routeId).map(run => run.start)),
    stopToStop: sorted(stopToStopRuns(gtfs, stop, new Set([last]), 'Weekday', new Set([routeId])).runs.map(run => run.start)),
    connections: sorted(connection.eventsOn('20261209', stop).filter(e => e.routeId === routeId && e.departure != null).map(e => e.departure!)),
  };
}
const minutes = (times: readonly string[]) => times.map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));

describe('every reader counts a bus once (CIV-7659)', () => {
  it('a row that repeats the listed trips adds none (UGA M and L)', async () => {
    for (const [route, first, last, listed] of [['5738', 'm1', 'm3', M_SCHEDULED], ['5746', 'l1', 'l2', L_SCHEDULED]] as const) {
      for (const [reader, starts] of Object.entries(await weekdayStarts(ugaFixtureZip(), route, first, last))) expect(starts, `${route} ${reader}`).toEqual(minutes(listed));
    }
  });
  it('a row outside the listed hours keeps its buses, and so does a route with no listed trips', async () => {
    const day = Array.from({ length: 44 }, (_, i) => 420 + i * 15), evening = [1140, 1170, 1200, 1230, 1260, 1290];
    for (const [reader, starts] of Object.entries(await weekdayStarts(ugaFixtureZip(), '9100', 'e1', 'e2'))) expect(starts, reader).toEqual([...day, ...evening]);
    for (const [reader, starts] of Object.entries(await weekdayStarts(ugaFixtureZip(), '9000', 't1', 't2'))) expect([reader, starts.length > 30]).toEqual([reader, true]);
  });
  it('trip times leave out the row that repeats the listed trips', async () => {
    // UGA's row takes another time than the trips it repeats (H: 28 min against 36). Here the row takes 50 and the trips 35.
    const zip = ugaFixtureZip(), stopTimes = await zip.file('stop_times.txt')!.async('string');
    zip.file('stop_times.txt', stopTimes.replace(`m-template,${hm(35)},${hm(35)}`, `m-template,${hm(50)},${hm(50)}`));
    const { gtfs } = await read(zip);
    const times = computeRunningTimes(gtfs, new Map(gtfs.routes.map((r: GtfsRoute) => [r.route_id, r])), serviceDays(gtfs).byDay, new Map()).get('5738::0::Weekday')!;
    expect([...new Set(Object.values(times.byHour))]).toEqual([35]);
  });
  it('two rows that give one bus count it once (Clemson Gold, afternoons)', async () => {
    for (const [reader, starts] of Object.entries(await weekdayStarts(clemsonGoldFixtureZip(), 'TL-69', 'TL-301', 'TL-307'))) {
      expect([reader, starts.length]).toEqual([reader, 53]);
      expect(starts.filter(start => start >= 825).every((start, i, list) => i === 0 || start - list[i - 1] > 15), reader).toBe(true);
    }
  });
  it('a row that is one early trip stays beside a timetable (CUE Gold)', async () => {
    for (const [reader, starts] of Object.entries(await weekdayStarts(cueBusFixtureZip(), 'TL-2', 'TL-48', 'TL-60'))) expect(starts, reader).toEqual(minutes(['05:15', '05:50', '06:00', '06:30', '07:07', '07:37', '08:14', '08:45']));
  });
  it('no other file turns these rows into departures itself', () => {
    const folder = resolve(__dirname, '..');
    const callers = readdirSync(folder, { recursive: true }).map(String).filter(f => f.endsWith('.ts') && !f.includes('__tests__') && /\bexpandTripFrequencyWindows\(/.test(readFileSync(resolve(folder, f), 'utf8')));
    // transit-utils.ts defines it; transit-phase1.ts leaves the repeats out after its own trip grouping.
    expect(callers.sort()).toEqual(['frequencyTemplates.ts', 'transit-phase1.ts', 'transit-utils.ts']);
  });
});
