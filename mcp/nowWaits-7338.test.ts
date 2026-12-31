/**
 * CIV-7338 (Atlas-Internal#2310): asked at 10:25 PM on a weekday which Calgary routes run every 30 min or better, routes_at_frequency counted the 503,
 * whose last bus had left at 10:21 PM, from the evening's "every 25 min".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { busiestHeadsign, gapsNow, longerOfTwoGaps, rowsMissService, serviceEndsSoon } from '../shared/gapNow';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { nowWaits, splitByNow, timesAround } from './nowWaits';
import { dateServiceOf, type ServiceDateTable } from '../shared/serviceDates';

const NOW = 22 * 60 + 25;
describe('the longest wait around one minute', () => {
  const row = { directionId: 0, headsign: 'Downtown', departureSpan: { first: 360, last: 1500 } };
  it('counts a gap that started in the hour before: buses at 9:50 and 10:40, asked at 10:25', () => {
    expect(gapsNow([{ ...row, maxGapByHour: { 21: 50, 22: 10 } }], NOW)[0]).toMatchObject({ gap: 50, from: 21 * 60, to: 23 * 60 });
  });
  it('goes back past an hour with no bus', () => {
    expect(gapsNow([{ ...row, maxGapByHour: { 20: 110, 21: null, 22: 10 } }], NOW)[0]).toMatchObject({ gap: 110, from: 20 * 60 });
  });
  it('gives no gap where this hour has none', () => {
    expect(gapsNow([{ ...row, maxGapByHour: { 21: 15 } }], NOW)[0].gap).toBeNull();
  });
  it('gives no gap once a direction\'s last bus has left, or before its first, though this hour holds one and the other direction runs on', () => {
    const gaps = { maxGapByHour: { 21: 10, 22: 10 } };
    const [on, ended] = gapsNow([{ ...row, ...gaps, departureSpan: { first: 360, last: 22 * 60 + 5 } }, { ...row, ...gaps, directionId: 1, departureSpan: { first: 360, last: 1500 } }], NOW);
    expect(on).toMatchObject({ directionId: 1, gap: 10 });
    expect(ended).toMatchObject({ directionId: 0, gap: null, last: 22 * 60 + 5 });
    expect(gapsNow([{ ...row, ...gaps, departureSpan: { first: 22 * 60 + 40, last: 1500 } }], NOW)[0]).toMatchObject({ gap: null, first: 22 * 60 + 40 });
  });
  it('reads a row whose first bus isn\'t saved, since buses were already running when its hours began (CTA 3), and still not after its last', () => {
    const rows = (last: number) => [{ ...row, departureSpan: { last }, maxGapByHour: { 21: 11, 22: 12 } }];
    expect(gapsNow(rows(1532), NOW)[0].gap).toBe(12);
    expect(gapsNow(rows(NOW - 5), NOW)[0].gap).toBeNull();
    expect(serviceEndsSoon(rows(NOW + 8), '0', NOW)).toBe(true);
  });
  it('reads a row whose last bus isn\'t saved, since buses run on past its hours', () => {
    const rows = [{ ...row, departureSpan: { first: 360 }, maxGapByHour: { 21: 11, 22: 12 } }];
    expect(gapsNow(rows, NOW)[0]).toMatchObject({ gap: 12, last: null });
    expect(serviceEndsSoon(rows, '0', NOW)).toBe(false);
  });
  it('gives no gap in a row\'s break, so its next trains don\'t speak for now', () => {
    const howard = { ...row, departureSpan: { last: 1555, gaps: [[859, 1132]] as Array<[number, number]> }, maxGapByHour: { 14: 273, 18: 10 } };
    expect(gapsNow([howard], 18 * 60 + 30)[0].gap).toBeNull();
    expect(gapsNow([howard], 18 * 60 + 55)[0].gap).not.toBeNull();
  });
  it('never lets a two-trip short turn speak for a direction still running (TTC 506 westbound, 12:10 AM)', () => {
    const rows: Parameters<typeof gapsNow>[0] = [
      { directionId: 1, headsign: 'Coxwell and Queen', departureSpan: { first: 1120, last: 1365 }, maxGapByHour: { 18: 246 }, departuresByHour: { 18: 1, 22: 1 } },
      { directionId: 1, headsign: 'High Park', departureSpan: { first: 306, last: 1258 }, maxGapByHour: { 19: 10, 20: 10 }, departuresByHour: { 19: 7, 20: 7 } },
    ];
    const minute = 24 * 60 + 10, starts = [1431, 1441, 1451, 1461, 1511];
    const [west] = gapsNow(rows, minute);
    expect(west.gap).toBeNull();
    expect(rowsMissService(west.gap, longerOfTwoGaps(starts, minute))).toBe(true);
    expect(rowsMissService(west.gap, longerOfTwoGaps([1120, 1365], minute))).toBe(false);
    expect(busiestHeadsign(rows, '1')).toBe('High Park');
  });
  it('reads the times where service ends in this hour or stops for over an hour in the next, and not where it is only starting', () => {
    const row = (first: number, last: number, maxGapByHour: Record<string, number | null>) => [{ directionId: 0, headsign: 'A', departureSpan: { first, last }, maxGapByHour }];
    expect(serviceEndsSoon(row(305, 1353, { 21: 30, 22: 30 }), '0', 1345)).toBe(true); // CTA 112, Sunday 10:25 PM: one more bus, at 10:33 PM
    expect(serviceEndsSoon(row(369, 1093, { 8: 30, 9: 394 }), '0', 510)).toBe(true); // Regina 16, 8:30 AM: none from 8:57 AM to 3:01 PM
    expect(serviceEndsSoon(row(369, 1500, { 22: 30, 23: 30 }), '0', 1345)).toBe(false);
    expect(serviceEndsSoon(row(380, 1500, { 6: 30, 7: 30 }), '0', 390)).toBe(false);
    expect(serviceEndsSoon(row(380, 1353, { 22: 30 }), '1', 1345)).toBe(false);
  });
  it('takes the longer of the gap now and the next one, and none after the last bus', () => {
    expect(longerOfTwoGaps([1340, 1352, 1387], NOW)).toBe(35);
    expect(longerOfTwoGaps([1300, 1330], NOW)).toBeNull();
  });
});

describe('routes_at_frequency asked about now', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('leaves out a route whose service has ended, and says when', async () => {
    const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
    const route = (id: string, ended: boolean) => fixture.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: id, routeShortName: id, routeLongName: `Route ${id}`, maxGapByHour: ended ? { 20: 12, 21: 12 } : { 20: 12, 21: 12, 22: 12 }, departureSpan: { first: 360, last: ended ? 1321 : 1500 } } }));
    const data = await import('./atlasData');
    const agency = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.43] as [number, number] };
    data.useStore(memoryStore({ catalog: [agency], meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: JSON.parse(JSON.stringify([...route('A', false), ...route('B', true)])) } }));
    vi.stubEnv('ATLAS_MCP_NOW_AT', String(Date.parse('2026-12-23T03:25:00Z') / 1000)); // Tuesday 10:25 PM in Toronto
    const { handlers } = await import('./tools');
    const res = await handlers.routes_at_frequency({ agency: 'FX', period: 'now', every: 30 }) as { meetingCount: number; meeting: Array<{ route: string; rightNow: string }>; notThisOftenNow: Array<{ route: string; rightNow: string }> };
    expect(res.meetingCount).toBe(1);
    expect(res.meeting[0]).toMatchObject({ route: 'A' });
    expect(res.meeting[0].rightNow).toMatch(/^longest wait 12 min toward .+, from 9 to 11 PM/);
    expect(res.notThisOftenNow[0]).toMatchObject({ route: 'B' });
    expect(res.notThisOftenNow[0].rightNow).toMatch(/^last bus toward .+ left at 10:01 PM/);
  });
  /** One route at a small agency, asked at 10:25 PM: its rows' longest wait and last bus each way, and each trip's start and time at the direction's read stop (2083 south, 2048 north; -1 where it doesn't call there). */
  const askedNow = async (longest: [number, number], lasts: [number, number], trips: Array<[dir: number, start: number, at: number, again?: number]>, serviceDates?: ServiceDateTable, unread?: 'stops' | 'index') => {
    const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: { directionId: number } & Record<string, unknown> }> };
    const every = (min: number) => ({ 20: min, 21: min, 22: min });
    const features = [0, 1].map(dir => fixture.features.find(f => f.properties.directionId === dir)!)
      .map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: 'A', routeShortName: 'A', routeLongName: 'Route A', maxGapByHour: every(longest[f.properties.directionId]), departureSpan: { first: 360, last: lasts[f.properties.directionId] } } }));
    const places = ['S0', '2083', 'S1', '2048', 'End'];
    const timetable: Timetable = {
      v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places, routes: [['A', 'A']], headsigns: ['South', 'North'], tripDirections: trips.map(([dir]) => dir),
      trips: trips.map(([dir, start, at, again]) => [0, dir, 1, [dir * 2, start, start, ...(at < 0 ? [] : [dir * 2 + 1, at, at]), ...(again ? [dir * 2 + 1, again, again] : []), 4, (again ?? Math.max(at, start)) + 10, (again ?? Math.max(at, start)) + 10]] as Timetable['trips'][number]),
    };
    const { index, shards } = splitTimetable(timetable), data = await import('./atlasData');
    const agency = { slug: 'fixture2', name: 'Fixture Two', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.43] as [number, number] };
    const base = memoryStore({ catalog: [agency], meta: { fixture2: { shortName: 'F2', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture2: JSON.parse(JSON.stringify(features)) }, ...(serviceDates ? { serviceDates } : {}) });
    data.useStore({ ...base, stops: async () => places.map((id, i) => ({ id, name: `${id} St`, lat: 43.7 + i / 100, lon: -79.4, routeIds: ['A'] })), timetableIndex: async () => (unread === 'index' ? null : index), timetableShard: async (_slug, n) => (unread === 'stops' ? null : shards[n].places) });
    vi.stubEnv('ATLAS_MCP_NOW_AT', String(Date.parse('2026-12-23T03:25:00Z') / 1000));
    const { handlers } = await import('./tools');
    const res = await handlers.routes_at_frequency({ agency: 'F2', period: 'now', every: 30 }) as { meetingCount: number; meetingNowCount?: number; today?: string; answerMustCover?: string; meeting: Array<{ rightNow: string }>; notThisOftenNow?: Array<{ rightNow: string }>; nowReading?: string; figureNote?: string };
    return res;
  };
  it('reads the times where the two readings disagree each way, though each has one direction that passes', async () => {
    // Southbound the rows say 12 min and the buses are 60 apart; northbound buses leave the terminal every 12 but pass 60 apart.
    const res = await askedNow([12, 60], [1500, 1500], [[0, 1300, 1305], [0, 1360, 1365], [0, 1420, 1425], [1, 1340, 1344], [1, 1352, 1404], [1, 1364, 1464], [1, 1376, 1500]]);
    expect(res.meetingCount).toBe(0);
    expect(res.notThisOftenNow![0].rightNow.match(/buses 60 min apart at 10:25 PM/g)).toHaveLength(2);
  });
  it('keeps a route one direction still meets, naming that direction first and saying the other has one bus left (Strategy, 2026-12-25)', async () => {
    const north = [1341, 1353, 1365, 1377, 1389, 1401].map((at): [number, number, number] => [1, at - 4, at]);
    const res = await askedNow([18, 12], [1353, 1401], [[0, 1312, 1317], [0, 1330, 1335], [0, 1348, 1353], ...north]);
    expect(res.meetingCount).toBe(1);
    expect(res.meeting[0].rightNow).toMatch(/^buses 12 min apart at 10:25 PM toward .+; one more bus toward .+, at 10:33 PM$/);
  });
  it('moves a route with one bus left at the stop its wait is read at, though its rows, read further along, end later (Medicine Hat 10, Sunday)', async () => {
    const trips = [0, 1].flatMap(dir => [1290, 1320, 1350].map((start): [number, number, number] => [dir, start, start + 5]));
    const res = await askedNow([30, 30], [1385, 1385], trips);
    expect(res.meetingCount).toBe(0);
    expect(res.notThisOftenNow![0].rightNow.match(/one more bus toward .+?, at 10:35 PM/g)).toHaveLength(2);
  });
  it('reads night trips an agency writes as the next morning\'s (CTA Red Line, 3:30 AM), and 5 to 6 AM, which no row has a gap for', async () => {
    // Written 0:00 to 5:45, every 15 min, then on through the day: at 3:30 AM the answer said "one more train, at 4:48 AM", and at 5:30 that the last had left.
    const allDay = [0, 1].flatMap(dir => Array.from({ length: 94 }, (_, i): [number, number, number] => [dir, i * 15, i * 15 + 5]));
    await askedNow([15, 15], [1728, 1728], allDay);
    const data = await import('./atlasData'), agency = (await data.publicAgencies()).find(a => a.slug === 'fixture2')!, routes = await data.routeList(agency, 'Weekday');
    for (const [minute, clock] of [[1650, '3:30'], [1770, '5:30']] as const) {
      const [wait] = (await nowWaits(agency, 'Weekday', minute, 30, routes)).values();
      expect(wait.meets, clock).toBe(true);
      expect(wait.now).toMatch(new RegExp(`^buses 15 min apart at ${clock} AM toward .+; buses 15 min apart at ${clock} AM toward `));
    }
  });
  it('reads the figure\'s own stop at night while the last buses may still be on the road (CTA Green Line, 1:20 AM)', async () => {
    // The last start is at 1 AM; buses pass the stop every 12 min until 1:46.
    const trips = [0, 1].flatMap(dir => Array.from({ length: 12 }, (_, i): [number, number, number] => [dir, 1368 + i * 12, 1414 + i * 12]));
    await askedNow([12, 12], [1500, 1500], trips);
    const data = await import('./atlasData'), agency = (await data.publicAgencies()).find(a => a.slug === 'fixture2')!, routes = await data.routeList(agency, 'Weekday');
    const [wait] = (await nowWaits(agency, 'Weekday', 1520, 30, routes)).values();
    expect(wait.meets).toBe(true);
    expect(wait.now).toMatch(/^buses 12 min apart at 1:20 AM toward /);
  });
  it('says the last bus left, not the wait its row still gives (NJ Transit 27, 1:20 AM)', async () => {
    const res = await askedNow([35, 35], [1385, 1385], [0, 1].flatMap(dir => [1230, 1265, 1300, 1335].map((start): [number, number, number] => [dir, start, start + 5])));
    expect(res.meetingCount).toBe(0);
    expect(res.notThisOftenNow![0].rightNow).toMatch(/^last bus toward .+ left at 10:20 PM; last bus toward .+ left at 10:20 PM$/);
    expect(res.figureNote).toContain('never call it a typical-wait count');
  });
  it('never takes a stop two late trips call at for the whole direction (MBTA SL3 toward South Station, CIV-7978)', async () => {
    // Every 10 min each way all evening. Southbound, only the last two trips call at the stop the figure names; northbound, every one does.
    const all = Array.from({ length: 24 }, (_, i) => 1200 + i * 10), late = all.slice(-2);
    const res = await askedNow([14, 40], [1500, 1500], [...all.map((t): [number, number, number] => [0, t, late.includes(t) ? t + 5 : -1]), ...all.map((t): [number, number, number] => [1, t, t + 5])]);
    expect(res.meetingCount).toBe(1);
    expect(res.meeting[0].rightNow).toContain('longest wait 14 min toward ');
    expect(res.meeting[0].rightNow).not.toMatch(/first bus/);
  });
  it('says when the buses set off, where few of them call at the figure\'s stop and no wait is left (CIV-7978)', async () => {
    // Five trips early in the evening and one at 11:20 PM, the only one that calls there: "first bus at 11:25 PM" was wrong.
    const trips = [0, 1].flatMap(dir => [1080, 1100, 1120, 1140, 1160, 1400].map((t): [number, number, number] => [dir, t, t === 1400 ? t + 5 : -1]));
    const res = await askedNow([12, 12], [1500, 1500], trips);
    expect(res.meetingCount).toBe(0);
    expect(res.notThisOftenNow![0].rightNow).toMatch(/^one more bus toward .+, at 11:20 PM; one more bus toward .+, at 11:20 PM$/);
  });
  it('never says the last bus has left while more set off later from elsewhere (MBTA 4, CIV-7978)', async () => {
    // Four of six call at the stop, all by 7:05 PM, and the row's own hours end there. Two more set off at 10:40 and 11:20 PM.
    const trips = [0, 1].flatMap(dir => [1080, 1100, 1120, 1140, 1360, 1400].map((t): [number, number, number] => [dir, t, t < 1200 ? t + 5 : -1]));
    const res = await askedNow([12, 12], [1145, 1145], trips);
    expect(JSON.stringify(res)).not.toMatch(/last bus/);
    expect(JSON.stringify(res)).toMatch(/next bus toward South at 10:40 PM; next bus toward North at 10:40 PM/);
  });
  it('never says the first bus is still to come hours after buses set off (MBTA 351, CIV-7978)', async () => {
    const trips = [0, 1].flatMap(dir => [1080, 1100, 1120, 1360, 1380, 1400, 1420].map((t): [number, number, number] => [dir, t, t > 1200 ? t + 5 : -1]));
    const res = await askedNow([12, 12], [1500, 1500], trips);
    expect(JSON.stringify(res)).not.toMatch(/first bus/);
  });
  it('gives no wait for now where trains calling twice at the stop would fill the gap (CTA Purple Line at Howard, 6:30 PM)', async () => {
    // Each way: trips that pass the stop, turn and pass it again an hour on, every 10 min until 10:10 PM. After that only the second calls are left.
    const back = [0, 1].flatMap(dir => Array.from({ length: 12 }, (_, i): [number, number, number, number] => [dir, 1215 + i * 10, 1220 + i * 10, 1290 + i * 10]));
    const res = await askedNow([74, 74], [1500, 1500], back);
    expect(res.meetingCount).toBe(1);
    expect(res.meeting[0].rightNow).toBeUndefined();
    expect(res.nowReading).toMatch(/For 1 of the routes counted \(A\), Atlas has only the figure for /);
  });
  it('keeps the morning\'s first bus apart from the evening\'s last (12:30 AM, last bus at 12:15)', () => {
    const times = [360, 390, 1395, 1425, 1455];
    expect(timesAround(times, 1470)).toEqual(times);
    expect(timesAround(times, 1440).at(-1)).toBe(1455);
    expect(timesAround([5, 360, 390, 1395, 1425], 1430)).toEqual([360, 390, 1395, 1425, 1445]);
    expect(timesAround(times, 700)).toEqual(times);
    // A night bus written 1:00 to 5:00 AM, asked at 12:30: its first is at 1:00, not its last at 5:00.
    expect(timesAround([60, 120, 180, 240, 300], 1470)).toEqual([1500, 1560, 1620, 1680, 1740]);
  });
  it('says the last bus\'s time, never "one more", where no timetable says how many are left', async () => {
    await askedNow([12, 12], [1500, 1500], [[0, 1300, 1305]], undefined, 'index');
    const data = await import('./atlasData'), agency = (await data.publicAgencies()).find(a => a.slug === 'fixture2')!, routes = await data.routeList(agency, 'Weekday');
    const [wait] = (await nowWaits(agency, 'Weekday', 1390, 30, routes)).values();
    expect(wait.now).toMatch(/^last bus toward .+ at 1 AM; last bus toward .+ at 1 AM$/);
  });
  it('leaves out a route with no trips today only when today is the day asked about', async () => {
    await askedNow([12, 12], [1500, 1500], [0, 1].flatMap(dir => Array.from({ length: 12 }, (_, i): [number, number, number] => [dir, 1300 + i * 12, 1305 + i * 12])));
    const data = await import('./atlasData'), agency = (await data.publicAgencies()).find(a => a.slug === 'fixture2')!, routes = await data.routeList(agency, 'Weekday');
    const service = dateServiceOf({ from: '20261222', days: 1, agencies: { fixture2: { routes: [['A', ['A']]], patterns: [{ day: 0, differs: [[0, 0, null, null, 24, 1300, 1432]] } as never], dates: [0] } } }, 'fixture2', '20261222');
    const listed = routes.map(r => ({ route: r.name, longName: r.longName, mode: r.mode }));
    expect((await splitByNow(agency, 'Weekday', { minutes: 1345, service, day: 'Weekday' }, 30, listed)).now).toHaveLength(0);
    expect((await splitByNow(agency, 'Weekday', { minutes: 1345, service, day: 'Saturday' }, 30, listed)).now).toHaveLength(1);
  });
  it('says a wait read at the first stop is, where the figure\'s own stop can\'t be read', async () => {
    const trips: Array<[number, number, number]> = [[0, 1300, 1305], [0, 1360, 1365], [0, 1420, 1425], [1, 1300, 1305], [1, 1360, 1365], [1, 1420, 1425]];
    const res = await askedNow([12, 12], [1500, 1500], trips, undefined, 'stops');
    expect(res.meetingCount).toBe(0);
    expect(res.notThisOftenNow![0].rightNow.match(/buses 60 min apart at 10:25 PM at the first stop toward /g)).toHaveLength(2);
  });
  it('never counts a route with no trips today, and splits nothing on a date with no service at all (CIV-7507)', async () => {
    const often = [0, 1].flatMap(dir => Array.from({ length: 12 }, (_, i): [number, number, number] => [dir, 1300 + i * 12, 1305 + i * 12]));
    const table = (pattern: unknown): ServiceDateTable => ({ from: '20261222', days: 1, agencies: { fixture2: { routes: [['A', ['A']]], patterns: [pattern as never], dates: [0] } } });
    expect((await askedNow([12, 12], [1500, 1500], often, table({ day: 0 }))).meetingCount).toBe(1);
    const out = await askedNow([12, 12], [1500, 1500], often, table({ day: 0, differs: [[0, 0, null, null, 24, 1300, 1432]] }));
    expect(out.meetingCount).toBe(0);
    expect(out.notThisOftenNow![0].rightNow).toMatch(/^This route has no trips on /);
    const none = await askedNow([12, 12], [1500, 1500], often, table(null));
    expect(none.nowReading).toBeUndefined();
    expect(none.notThisOftenNow).toBeUndefined();
    expect(none.today).toMatch(/has no .* on /);
    expect(none.answerMustCover).toMatch(/on an ordinary \w+, none of them on /);
    expect(none.meetingNowCount).toBe(0);
  });
});
