import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../shared/config';
import { attachStopEdges, extractStopEdges } from '../../shared/stopEdges';
import { buildStopRoutes, stopRouteDirectionGap, stopRowHeadway, stopRowRangeLow } from '../../shared/stopRoutes';
import type { StopBranch } from '../../shared/stopRowFigures';
import { testStopRows, type UnevenMarks } from '../../shared/unevenStopRows';
import { processGtfsBuffer } from '../process-core';
import { computePeriodHeadways } from '../headway/periods';
import { packUneven, unevenAt } from '../../shared/unevenStops';
import { threeBusHours } from '../threeBusHours';
import { createSameSignDepartures, endsReadApart, longestWaitFilled, nightBuses, unevenPeriods } from '../unevenStops';

// CIV-7566: a stop card line whose buses fail the shared evenness test (CIV-4883) never says one number. Real buses, week of December 9, 2026.
const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
/** Hamilton 41 to Meadowlands Terminal at stop 3252, weekday 6–9 AM. */
const HAMILTON = at('6:09 6:32 6:52 7:12 7:32 7:38 7:48 7:52 8:07 8:22 8:24 8:31 8:35 8:37 8:52');

interface Case { toward?: { buses: number[]; number: number }; marked?: boolean; words?: string; pooled?: number; low?: number }
/** Lines that pass the test, the first of each agency's two as near its limit as any found. */
const STEADY: Array<[string, string, PeriodKey]> = [
  ['Pace 223 to Rosemont at 223e0040, weekday 9 AM to 3 PM', '9:12 9:51 10:27 11:31 12:47 13:51 14:41 14:53', 'midday'],
  ['Pace 381 to 95th/Dan Ryan at 381e0160, weekday 3–7 PM', '15:06 15:21 15:37 15:52 16:07 16:22 16:36 16:51 17:06 17:21 17:36 17:51 18:06 18:21 18:35 18:50', 'pmPeak'],
  ['Brampton 50 to Gore Road South at 22080602, weekday 9 AM to 3 PM', '9:00 9:42 10:12 10:41 11:07 11:47 12:40 13:20 13:48 14:15 14:52', 'midday'],
  ['Brampton 14 to Torbram North at 2850, weekday 3–7 PM', '15:07 15:16 15:25 15:34 15:43 15:52 16:01 16:10 16:19 16:28 16:37 16:45 16:54 17:03 17:15 17:25 17:33 17:43 17:52 18:03 18:09 18:18 18:26 18:35 18:44 18:54', 'pmPeak'],
  ['TriMet 6 to Jantzen Beach at 6256, Saturday 9 AM to 3 PM', '9:28 10:11 10:45 11:27 11:57 12:28 12:58 13:29 14:02 14:33', 'midday'],
  ['TriMet 35 to Oregon City at 6345, Sunday 9 AM to 3 PM', '9:10 9:37 10:10 10:38 11:11 11:39 12:11 12:39 13:11 13:39 14:11 14:39', 'midday'],
];

/** CIV-6520's dry run: lines that said "Irregular" and would give one number (dry run 51836526045). [line, that number, buses, part of the day] */
const FROM_IRREGULAR: Array<[string, number, string, PeriodKey]> = [
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4188', 45, '9:03 9:48 10:18 11:18 11:46 12:18 13:33 14:33', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4190', 45, '9:04 9:49 10:19 11:19 11:47 12:19 13:34 14:34', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4194', 45, '9:04 9:49 10:19 11:19 11:47 12:19 13:34 14:34', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4192', 45, '9:04 9:49 10:19 11:19 11:47 12:19 13:34 14:34', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4198', 45, '9:05 9:50 10:20 11:20 11:48 12:20 13:35 14:35', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4196', 45, '9:05 9:50 10:20 11:20 11:48 12:20 13:35 14:35', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4200', 45, '9:06 9:51 10:21 11:21 11:49 12:21 13:36 14:36', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4204', 45, '9:06 9:51 10:21 11:21 11:49 12:21 13:36 14:36', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4202', 45, '9:06 9:51 10:21 11:21 11:49 12:21 13:36 14:36', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4206', 45, '9:07 9:52 10:22 11:22 11:50 12:22 13:37 14:37', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4214', 45, '9:08 9:53 10:23 11:23 11:51 12:23 13:38 14:38', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4212', 45, '9:08 9:53 10:23 11:23 11:51 12:23 13:38 14:38', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4210', 45, '9:08 9:53 10:23 11:23 11:51 12:23 13:38 14:38', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4218', 45, '9:10 9:55 10:25 11:25 11:53 12:25 13:40 14:40', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4220', 45, '9:10 9:55 10:25 11:25 11:53 12:25 13:40 14:40', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4222', 45, '9:10 9:55 10:25 11:25 11:53 12:25 13:40 14:40', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4224', 45, '9:11 9:56 10:26 11:26 11:54 12:26 13:41 14:41', 'midday'],
  ['CTtransit 215 to Downtown New Haven, Sunday 9 AM to 3 PM, at 4226', 45, '9:12 9:57 10:27 11:27 11:55 12:27 13:42 14:42', 'midday'],
  ['Lynx 08 to Regency Village, Saturday 6–9 AM, at 2447', 32, '6:03 6:59 7:33 8:03 8:33', 'amPeak'],
  ['Lynx 08 to Regency Village, Saturday 6–9 AM, at 2448', 32, '6:05 7:01 7:35 8:05 8:35', 'amPeak'],
  ['Lynx 08 to Regency Village, Saturday 6–9 AM, at 2821', 32, '6:06 7:02 7:36 8:06 8:36', 'amPeak'],
  ['Lynx 08 to Regency Village, Saturday 6–9 AM, at 2822', 32, '6:07 7:03 7:37 8:07 8:37', 'amPeak'],
  ['Lynx 08 to Regency Village, Saturday 6–9 AM, at 2823', 32, '6:08 7:04 7:38 8:08 8:38', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0125', 18, '6:00 6:16 6:31 6:43 6:58 7:18 7:38 7:56 8:23 8:53', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0140', 18, '6:01 6:17 6:32 6:44 6:59 7:19 7:39 7:57 8:24 8:54', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0145', 18, '6:01 6:17 6:32 6:44 6:59 7:19 7:39 7:57 8:24 8:54', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0135', 18, '6:01 6:17 6:32 6:44 6:59 7:19 7:39 7:57 8:24 8:54', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0150', 18, '6:02 6:18 6:33 6:45 7:00 7:20 7:40 7:58 8:25 8:55', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0155', 18, '6:03 6:19 6:34 6:46 7:01 7:21 7:41 7:59 8:26 8:56', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0090', 19, '6:12 6:27 6:39 6:54 7:14 7:34 7:52 8:19 8:49', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0105', 19, '6:13 6:28 6:40 6:55 7:15 7:35 7:53 8:20 8:50', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0100', 19, '6:13 6:28 6:40 6:55 7:15 7:35 7:53 8:20 8:50', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0110', 19, '6:14 6:29 6:41 6:56 7:16 7:36 7:54 8:21 8:51', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0115', 19, '6:15 6:30 6:42 6:57 7:17 7:37 7:55 8:22 8:52', 'amPeak'],
  ['Pace 223 to Tower Ln & Mark St, weekday 6–9 AM, at 223w0120', 19, '6:15 6:30 6:42 6:57 7:17 7:37 7:55 8:22 8:52', 'amPeak'],
];

/** The stop card line for these buses, from the same steps as the build. */
const line = (buses: number[], period: PeriodKey, { toward, marked = true, pooled, low }: Case = {}) => {
  const number = computePeriodHeadways(buses)[period]!;
  const uneven = unevenPeriods(buses, [{ [period]: number }]), unevenToward = toward ? unevenPeriods(toward.buses, [{ [period]: toward.number }]) : {};
  const properties: Record<string, unknown> = {
    routeId: '41', routeShortName: '41', agencySlug: 'hamilton', day: 'Weekday', directionId: 0, headsign: 'MEADOWLANDS TERMINAL', stretchRole: 'tail', stretchIndex: 0,
    stopOrder: ['s', 'end'], stopHeadways: { s: number }, stopPeriodHeadways: { s: { [period]: pooled ?? number } }, ...(low ? { stopPeriodRangeLows: { s: { [period]: low } } } : {}),
    headwayByPeriod: { [period]: number }, stopOwnDepartures: { s: { [period]: buses.length } }, stopOwnPeriodHeadways: { s: { [period]: number } },
    departuresByHour: Object.fromEntries([...new Set(buses.map(b => Math.floor(b / 60)))].map(h => [h, buses.filter(b => Math.floor(b / 60) === h).length])),
    ...(toward ? { stopPeriodDeparturesToward: { s: { [period]: toward.number } } } : {}),
    ...(marked ? { stopUneven: { s: { own: uneven, toward: unevenToward } } } : {}),
  };
  const built = [{ type: 'Feature', geometry: { type: 'LineString' }, properties }], file = extractStopEdges(built);
  const features = attachStopEdges(built, file, ['s']);
  const [route] = buildStopRoutes({ siblingIdsByAgency: { hamilton: new Set(['s']) }, routesByAgency: { hamilton: new Set(['41']) },
    layers: { hamilton: { type: 'FeatureCollection', features } } as never, day: 'Weekday', period, branchReadings: true });
  const [row] = route.branches;
  return { shown: [stopRowRangeLow(row, period), stopRowHeadway(row, period)], together: stopRouteDirectionGap(route.branches, period), properties, file };
};

describe('stop card lines whose buses come unevenly (CIV-7566)', () => {
  it('Hamilton 41 at 3252 loses its "every 13" for "every 13–23 min"', () => {
    expect(line(HAMILTON, 'amPeak', { marked: false }).shown).toEqual([null, 13]);
    expect(line(HAMILTON, 'amPeak').shown).toEqual([13, 23]);
  });

  it('a wait of 58 and 60 minutes among 30s is not "every 30" (Québec City 61 to Lebourgneuf, Saturday midday)', () => {
    const buses = at('9:32 10:30 11:30 12:00 12:30 12:59 13:29 13:59 14:29 14:59');
    expect(line(buses, 'midday').shown[1]).toBe(60);
  });

  it('never starts a range faster than the average wait, nor than the number it had (TriMet 6 at 1108, Saturday evening)', () => {
    const { shown } = line(at('19:21 19:36 19:51 20:21 20:36 20:51 21:16 21:31 22:04 22:34'), 'evening');
    expect(shown).toEqual([21, 33]);
  });

  it('under four buses it has no number, so its trips show', () => {
    expect(line(at('6:05 7:55 8:10'), 'amPeak').shown).toEqual([null, null]);
  });

  it('two bursts with hours between them are not "every 255" either (Brampton 20, weekday midday)', () => {
    expect(line(at('9:00 9:25 9:50 14:05 14:30 14:55'), 'midday').shown).toEqual([null, null]);
  });

  // Two buses a minute apart, then nothing for an hour (Strategy, 2026-12-25): the hour is the wait a person sees.
  const MCVEAN = at('9:15 10:07 10:08 11:12 11:13 12:17 12:18 13:22 13:23 14:27 14:28');
  const shows = (buses: number[], number: number, period: PeriodKey = 'midday') => {
    const mark = unevenPeriods(buses, [{ [period]: number }])[period];
    return mark == null || (mark.upTo != null && number > mark.upTo);
  };
  it('pairs of buses a minute apart keep the wait between pairs (Brampton 31 to McVean South, Sunday midday, at 00044480)', () => {
    expect(shows(MCVEAN, 64)).toBe(true);
    const alone = MCVEAN.filter((b, i) => b - (MCVEAN[i - 1] ?? 0) > 1);
    const shown = (marked: boolean) => line(alone, 'midday', { toward: { buses: MCVEAN, number: 64 }, marked }).shown;
    expect(shown(true)).toEqual(shown(false));
    expect(shown(true)).toEqual([null, 65]);
  });
  it('but never a number more than a minute under the longest wait between pairs', () => {
    expect(shows(MCVEAN, 63)).toBe(false);
    // The same stop on weekday mornings: pairs up to 34 minutes apart, and a line saying 32.
    expect(shows(at('6:18 6:52 6:53 7:23 7:24 7:56 7:57 8:27'), 32, 'amPeak')).toBe(false);
  });
  it('nor where the pairs come unevenly, or the buses are two minutes apart', () => {
    expect(shows(at('9:00 9:01 9:30 9:31 10:00 10:01 13:00 13:01'), 180)).toBe(false);
    expect(shows(MCVEAN.map((b, i) => (b - (MCVEAN[i - 1] ?? 0) === 1 ? b + 1 : b)), 64)).toBe(false);
  });

  it('a line showing its destination\u2019s number is tested on every bus going there', () => {
    const own = at('15:03 15:33 16:03 16:33 17:03 17:33 18:03 18:33');
    const even = own.flatMap(b => [b, b + 15]), uneven = [...own.slice(0, 4), ...own.slice(4).flatMap(b => [b, b + 15])];
    expect(line(own, 'pmPeak', { toward: { buses: even, number: 15 } }).shown).toEqual([null, 15]);
    expect(line(own, 'pmPeak', { toward: { buses: uneven, number: 15 } }).shown[1]).toBe(30);
  });

  // Strategy, 2026-12-26: a line keeps its number where all the buses it stands for pass, though its own list misses one.
  const KIMBALL = at('15:05 15:13 15:22 15:30 15:39 15:47 15:56 16:04 16:13 16:21 16:30 16:38 16:47 16:55 17:04 17:12 17:21 17:29 17:38 17:46 17:55 18:03 18:12 18:20 18:29 18:37 18:46 18:54');
  it('a line whose own list misses a train keeps its number where every train it stands for comes evenly (CTA Brown Line to Kimball at 41440, Saturday 3\u20137 PM)', () => {
    const own = KIMBALL.filter((_, i) => i !== 9);
    expect(unevenPeriods(own, [{ pmPeak: 9 }]).pmPeak).toMatchObject({ longest: 17 });
    expect(unevenPeriods(own, [{ pmPeak: 9 }], KIMBALL).pmPeak).toBeUndefined();
    // Every train, but unevenly: the range stays. So does it for a number faster than they come.
    expect(unevenPeriods(own, [{ pmPeak: 9 }], own).pmPeak).toMatchObject({ longest: 17 });
    expect(unevenPeriods(own, [{ pmPeak: 3 }], KIMBALL).pmPeak).toMatchObject({ longest: 9, upTo: 3 });
  });
  it('the buses a line stands for have its sign, go where its own go and can be boarded at the stop', () => {
    const trip = (minutes: number, end: string, more: object = {}) => [{ stopId: 'platform', minutes, seq: 1, ...more }, { stopId: end, minutes: minutes + 30, seq: 2, final: true }];
    const trips = new Map(Object.entries({ own: trip(600, 'far-1'), missed: trip(610, 'far-2'), short: trip(620, 'near'), other: trip(630, 'far-1'), closed: trip(640, 'far-1', { noPickup: true }), chained: trip(650, 'far-1', { counted: false }) }));
    const stations = new Map([['platform', 'station'], ['far-1', 'far'], ['far-2', 'far']]);
    const buses = createSameSignDepartures(new Map([['Brn::0::Saturday', trips]]), key => (key === 'other' ? 'Loop' : 'Kimball'), () => stations);
    expect(buses('Brn::0::Saturday', 'Kimball', 'station', [600])[0]).toEqual([600, 610]);
    // A bus nobody can board is the same day's, so a row that counts it still reads the ones that leave.
    expect(buses('Brn::0::Saturday', 'Kimball', 'station', [600])[1]).toEqual([640]);
    expect(buses('Brn::0::Saturday', 'Kimball', 'platform', [600])[0]).toEqual([600, 610]);
    expect(buses('Brn::0::Saturday', 'Kimball', 'far', [600])[0]).toEqual([]);
    expect(buses('Brn::0::Saturday', null, 'station', [600])).toEqual([[], [], new Map(), [], [], new Map(), []]);
  });

  // Strategy, 2026-12-26: a gap that a bus to the same last stop fills isn't one, where that bus has no line of its own on the card.
  describe('a gap filled by a bus to the same last stop whose sign has no line on the card', () => {
    type Bus = { sign: string; at: string; end?: string; dropOffOnly?: true };
    const card = (day: { period: PeriodKey; number: number; own: string; others: Bus[]; lines?: string[]; tripLines?: string[] }) => {
      const trips = new Map<string, Array<{ stopId: string; minutes: number; seq: number; final?: boolean; noPickup?: boolean }>>(), signs = new Map<string, string>();
      for (const { sign, at: times, end = 'last', dropOffOnly } of [{ sign: 'Own', at: day.own }, ...day.others] as Bus[]) {
        for (const minutes of at(times)) {
          const key = `${sign} ${minutes} ${end}`;
          signs.set(key, sign);
          trips.set(key, [{ stopId: 's', minutes, seq: 1, ...(dropOffOnly ? { noPickup: true } : {}) }, { stopId: end, minutes: minutes + 30, seq: 2, final: true }]);
        }
      }
      const own = at(day.own), [every, endingHere, otherSigns] = createSameSignDepartures(new Map([['g', trips]]), key => signs.get(key), () => new Map())('g', 'Own', 's', own);
      const marks = unevenPeriods(own, [{ [day.period]: day.number }], every, endingHere, otherSigns);
      // Through the file, as the card reads it.
      const read = unevenAt(packUneven({ s: { own: marks } }, ['s']), ['s'], ['s'])?.s;
      const row = (headsign: string, rest: object) => ({ headsign, directionId: 0, dirKey: 'a::r::0', service: { byPeriod: {} }, served: 1, ...rest }) as unknown as StopBranch & UnevenMarks;
      const line = row('Own', { rowHeadway: day.number, marks: read });
      testStopRows([line, ...(day.lines ?? []).map(sign => row(sign, { rowHeadway: null, periodText: '1 trip' })), ...(day.tripLines ?? []).map(sign => row(sign, { rowHeadway: null, tripsText: '1 trip from 12–1 PM' }))], day.period);
      return [stopRowRangeLow(line, day.period), stopRowHeadway(line, day.period)];
    };
    const NJT_400 = { period: 'midday' as const, number: 60, own: '9:09 10:09 12:09 13:09 14:09' }, IND_PK = { sign: 'Philadelphia Belmwr Ind Pk', at: '11:02' };
    const VIA_502 = { period: 'pmPeak' as const, number: 30, own: '15:18 15:48 16:18 16:48 17:17 17:47 18:46' }, CARTA_16 = { period: 'midday' as const, number: 40, own: '9:35 10:15 10:55 11:35 12:55 13:35 14:15 14:55' };

    it('keeps its number (NJ Transit 400 at 11525, VIA 502 at 11289, CARTA 16 at 163)', () => {
      expect(card({ ...NJT_400, others: [IND_PK] })).toEqual([null, 60]);
      expect(card({ ...VIA_502, others: [{ sign: 'North Star Transit Center Only', at: '18:16' }] })).toEqual([null, 30]);
      expect(card({ ...CARTA_16, others: [{ sign: 'Downtown Northgate Hwy 153', at: '12:15' }] })).toEqual([null, 40]);
    });
    it('gives the range with no such bus, or where it only drops off here or goes to another last stop', () => {
      expect(card({ ...NJT_400, others: [] })).toEqual([60, 120]);
      expect(card({ ...NJT_400, others: [{ ...IND_PK, dropOffOnly: true }] })).toEqual([60, 120]);
      expect(card({ ...NJT_400, others: [{ ...IND_PK, end: 'elsewhere' }] })).toEqual([60, 120]);
    });
    it('gives the range where that sign has a line on the card, which shows the bus already', () => {
      expect(card({ ...NJT_400, others: [IND_PK], lines: [IND_PK.sign] })).toEqual([60, 120]);
    });
    it('a line that gives only its trips is a line too (Milton 2 at MI2030, weekday midday)', () => {
      const day = { period: 'midday' as const, number: 30, own: '9:11 9:41 10:11 10:41 11:11 11:41 12:11 13:26 14:01 14:36', others: [{ sign: 'Milton District Hospital', at: '12:51' }] };
      expect(card(day)).toEqual([null, 30]);
      expect(card({ ...day, tripLines: ['Milton District Hospital'] })).toEqual([30, 75]);
    });
    // Through the card itself: a line with no marks of its own must count as a line of its direction, and only of its own (UX, 2026-12-30).
    it('knows every line on the built card, one with no marks included', () => {
      const own = at(NJT_400.own), marks = { midday: { low: 60, longest: 120, fill: { signs: [IND_PK.sign], passes: [[1, 0]] as Array<[number, number]> } } };
      const built = (other: { directionId: number } | null) => {
        const row = (headsign: string, directionId: number, buses: number[], number: number | null, more: object = {}) => ({ type: 'Feature', geometry: { type: 'LineString' }, properties: {
          routeId: '400', routeShortName: '400', agencySlug: 'njt', day: 'Weekday', directionId, headsign, stretchRole: 'tail', stretchIndex: 0, stopOrder: ['s', `end-${headsign}`],
          stopHeadways: { s: number }, stopPeriodHeadways: { s: { midday: number } }, headwayByPeriod: { midday: number }, stopOwnDepartures: { s: { midday: buses.length } }, stopOwnPeriodHeadways: { s: { midday: number } },
          departuresByHour: Object.fromEntries(buses.map(b => [Math.floor(b / 60), 1])), ...more } });
        const features = [row('Own', 0, own, 60, { stopUneven: { s: { own: marks } } }), ...(other ? [row(IND_PK.sign, other.directionId, at('10:02 11:02 12:02'), 60)] : [])];
        const lines = buildStopRoutes({ siblingIdsByAgency: { njt: new Set(['s']) }, routesByAgency: { njt: new Set(['400']) }, layers: { njt: { type: 'FeatureCollection', features } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'midday' }).flatMap(route => route.branches);
        const line = lines.find(l => l.headsign === 'Own')!;
        return { signs: lines.map(l => l.headsign).sort(), shown: [stopRowRangeLow(line, 'midday'), stopRowHeadway(line, 'midday')], leftOn: lines.some(l => 'unevenTest' in l || 'dirKey' in l) };
      };
      expect(built(null)).toEqual({ signs: ['Own'], shown: [null, 60], leftOn: false });
      expect(built({ directionId: 0 })).toEqual({ signs: ['Own', IND_PK.sign], shown: [60, 120], leftOn: false });
      expect(built({ directionId: 1 })).toEqual({ signs: ['Own', IND_PK.sign], shown: [null, 60], leftOn: false });
    });
    it('counts only the signs with no line, where several fill the gaps', () => {
      const two = { period: 'midday' as const, number: 30, own: '9:00 9:30 10:30 11:00 11:30 12:30 13:00', others: [{ sign: 'A', at: '10:00' }, { sign: 'B', at: '12:00' }] };
      expect(card(two)).toEqual([null, 30]);
      expect(card({ ...two, lines: ['B'] })[1]).toBe(60);
      expect(card({ ...two, lines: ['A', 'B'] })[1]).toBe(60);
      // One that fills nothing, listed or not, changes nothing.
      expect(card({ ...two, others: [...two.others, { sign: 'C', at: '9:01' }], lines: ['C'] })).toEqual([null, 30]);
    });
    it('still gives the range where the gap is only partly filled, or the number is faster than they all come', () => {
      expect(card({ ...NJT_400, own: '9:09 10:09 14:09 14:39 14:59', others: [IND_PK] })[1]).toBe(240);
      expect(card({ ...NJT_400, number: 15, others: [IND_PK] })).toEqual([60, 120]);
    });
    it('with many signs, all of them together are tested', () => {
      const many = ['A', 'B', 'C', 'D', 'E'].map((sign, i) => ({ sign, at: `11:${String(i + 5).padStart(2, '0')}` }));
      expect(card({ ...NJT_400, own: '9:09 10:09 12:09 13:09 14:09', others: many })[1]).toBe(120);
      expect(card({ ...VIA_502, others: ['A', 'B', 'C', 'D', 'E'].map(sign => ({ sign, at: '18:16' })) })).toEqual([null, 30]);
    });
  });

  it('a train calling at the stop both ways counts once, by the call the row counts', () => {
    const round = (out: number, back: number) => [{ stopId: 'south', minutes: out, seq: 1 }, { stopId: 'loop', minutes: out + 20, seq: 2 }, { stopId: 'north', minutes: back, seq: 3 }, { stopId: 'far', minutes: back + 20, seq: 4, final: true }];
    const trips = new Map(Object.entries({ a: round(560, 600), b: round(570, 610) }));
    const buses = createSameSignDepartures(new Map([['Brn::0::Saturday', trips]]), () => 'Kimball', () => new Map([['south', 'station'], ['north', 'station']]));
    expect(buses('Brn::0::Saturday', 'Kimball', 'station', [560, 570])[0]).toEqual([560, 570]);
    expect(buses('Brn::0::Saturday', 'Kimball', 'station', [560, 610])[0]).toEqual([560, 610, 570].sort((x, y) => x - y).filter((m, i, l) => l.indexOf(m) === i));
  });
  it('a row that counts a bus ending at the stop still reads the ones that leave', () => {
    const own = [...KIMBALL.filter((_, i) => i !== 9), KIMBALL[3] + 1];
    expect(unevenPeriods(own, [{ pmPeak: 3 }], KIMBALL).pmPeak).toBeUndefined();
    expect(unevenPeriods(own, [{ pmPeak: 3 }], KIMBALL, [KIMBALL[3] + 1]).pmPeak).toMatchObject({ longest: 9 });
  });

  // Strategy, 2026-12-26: the top of a range is never under the longest wait among the line's own buses that people can board.
  describe('the longest wait counts every bus of the line, and the night that follows the evening', () => {
    it('buses the row\u2019s own list misses at the edge raise it (NJ Transit 139 to New York at 27427, weekday 6\u20139 AM)', () => {
      const own = at('5:31 5:56 6:08 6:22 6:38 7:08 7:23 7:42'), all = at('5:31 5:56 6:08 6:22 6:38 6:53 7:08 7:23 7:42 8:20');
      expect(unevenPeriods(own, [{ amPeak: 16 }]).amPeak).toMatchObject({ longest: 30 });
      expect(unevenPeriods(own, [{ amPeak: 16 }], all).amPeak).toMatchObject({ longest: 38 });
      expect(unevenPeriods(own, [{ amPeak: 16 }], all).amPeak?.low).toBe(unevenPeriods(own, [{ amPeak: 16 }]).amPeak?.low);
    });
    it('a list that holds fewer than the row\u2019s own never makes a wait (CTA 85 at 41280, weekday 7\u201311 PM)', () => {
      const own = at('19:06 19:16 19:26 19:35 19:45 19:55 20:05 20:15 20:25 20:35 20:45 20:55 21:05 21:19 21:38 21:58 22:18 22:39');
      expect(unevenPeriods(own, [{ evening: 10 }], own.filter(m => m < 1200 || m > 1290), own.filter(m => m >= 1200 && m <= 1290)).evening).toMatchObject({ longest: 21 });
    });
    // Monday's list opens with Sunday night's buses.
    const CTA_49 = at('0:41 1:08 1:36 23:04 23:19 23:34 23:49 24:04 24:19');
    it('after midnight, the next morning\u2019s buses are the night\u2019s (CTA 49 at 8226, weekday)', () => {
      expect(unevenPeriods(CTA_49, [{ late: 15 }], CTA_49).late).toBeUndefined();
      expect(unevenPeriods(CTA_49, [{ late: 15 }], CTA_49, [], new Map(), at('24:38 25:06 25:36')).late).toMatchObject({ longest: 30 });
    });
    it('a date\u2019s own buses after midnight are the night before\u2019s (CTA 8 at 5757, Saturday: 21 minutes at most, not 29)', () => {
      const own = at('0:22 0:45 23:00 23:17 23:35 23:53');
      expect(unevenPeriods(own, [{ late: 18 }], own).late).toBeUndefined();
      expect(unevenPeriods(own, [{ late: 18 }], own, [], new Map(), at('24:11 24:32 24:50')).late).toBeUndefined();
      expect(unevenPeriods(own, [{ late: 18 }], own, [], new Map(), at('24:11 24:32 25:12')).late).toMatchObject({ longest: 40 });
    });
    it('a longer wait on the real night isn\u2019t hidden by the night before\u2019s buses (M15 at 401675, Saturday)', () => {
      const own = at('0:10 0:36 23:02 23:14 23:26 23:38 23:50');
      expect(unevenPeriods(own, [{ late: 12 }], own, [], new Map(), at('24:02 24:13 24:25 24:37 24:48 25:03 25:33')).late).toMatchObject({ longest: 30 });
    });
    it('a long wait over midnight shows (CTA 54 to Cicero & Chicago at 10292, weekday: 11:34 PM, then 1:18)', () => {
      const own = at('1:18 1:38 23:00 23:34');
      expect(unevenPeriods(own, [{ late: 34 }], own, [], new Map(), at('25:18 25:38')).late).toMatchObject({ longest: 104 });
    });
    it('where the next morning has no buses the number stays (PATCO at 2, Sunday: trains at 11:02 and 11:32 PM)', () => {
      const own = at('0:02 1:02 23:02 23:32');
      expect(unevenPeriods(own, [{ late: 30 }], own).late).toBeUndefined();
      expect(threeBusHours(at('0:02 23:02 23:32'), nightBuses(at('0:02 23:02 23:32'), []))).toEqual({});
      expect(threeBusHours(at('0:12 22:10 23:02 23:50'), nightBuses(at('0:12 22:10 23:02 23:50'), at('25:10'))).late).toEqual([23, 25]);
    });
    it('a night that comes evenly keeps its number, and no line gains a range', () => {
      expect(unevenPeriods(CTA_49, [{ late: 15 }], CTA_49, [], new Map(), at('24:30 24:45 25:00 25:15 25:30 25:45')).late).toBeUndefined();
      const even = at('0:15 0:45 1:15 1:45 23:15 23:45');
      expect(unevenPeriods(even, [{ late: 30 }], even, [], new Map(), at('25:45')).late).toBeUndefined();
    });
    it('reads only the evening\u2019s own timetable: another day\u2019s buses leave today\u2019s number', () => {
      expect(unevenPeriods(CTA_49, [{ late: 15 }], CTA_49.map(m => m + 1), [], new Map(), at('25:36')).late).toBeUndefined();
    });
    it('counts only the line\u2019s buses after midnight that people can board, to the same last stop', () => {
      const bus = (minutes: number, end = 'last', noPickup?: true) => [{ stopId: 's', minutes, seq: 1, noPickup }, { stopId: end, minutes: minutes + 9, seq: 2, final: true }];
      const night = new Map([['g', new Map([['own', bus(1478)], ['elsewhere', bus(1490, 'other')], ['drops off', bus(1500, 'last', true)], ['another sign', bus(1510)]])]]);
      const buses = createSameSignDepartures(new Map([['g', new Map([['evening', bus(1384)]])]]), key => (key === 'another sign' ? 'Other' : 'Own'), () => new Map(), () => night);
      expect(buses('g', 'Own', 's', [1384]).slice(3)).toEqual([[1478], [1478, 1510], new Map([['Other', [1510]]]), []]);
    });
  });

  it('a destination\u2019s range stays only where both its ends read the same buses', () => {
    // CDTA 85 via 5th Ave at 00358, weekday 6\u20139 AM: the sign's buses go to two last stops, and the destination's list leaves out the 6:50 and the 7:40.
    const viaFifth = at('6:17 7:20 8:05 8:47'), listed = at('6:17 7:20 8:05 8:25 8:47'), going = at('6:17 6:50 7:20 7:40 8:05 8:25 8:47'), numbers = { amPeak: 34 }, marks = unevenPeriods(listed, [numbers], listed);
    expect(marks.amPeak).toMatchObject({ low: 38, longest: 63 });
    expect(endsReadApart(marks, numbers, viaFifth, going)).toEqual(['amPeak']);
    // London 01 to 1A Kipps Lane at COMMDEV4, weekday 3\u20137 PM: the 1A and the 1B, at both ends.
    const both = at('15:02 15:17 15:32 15:48 16:05 16:20 16:37 16:52 17:09 17:24 17:56 18:19 18:46'), kipps = at('15:17 15:48 16:20 16:52 17:24 18:19'), shown = { pmPeak: 17 }, range = unevenPeriods(both, [shown], both);
    expect(range.pmPeak).toMatchObject({ longest: 32 });
    expect(endsReadApart(range, shown, kipps, both)).toEqual([]);
    // CDTA 85 via 5th Ave and Stow at 04435, Sunday 3\u20137 PM: no bus to its last stops between 3:00 and 4:40 (the 3:54 ends at the college), so 45\u2013100 is true.
    const toManor = at('15:00 16:40 17:25 18:10 18:55'), sunday = { pmPeak: 45 }, manor = unevenPeriods(toManor, [sunday], toManor);
    expect(manor.pmPeak).toMatchObject({ low: 45, longest: 100 });
    expect(endsReadApart(manor, sunday, at('15:00 16:40 18:10'), toManor)).toEqual([]);
    // One of its own waits is as short as the range's start, or it has a single bus: nothing to test.
    expect(endsReadApart(marks, numbers, at('6:17 6:50 7:20'), going)).toEqual([]);
    expect(endsReadApart(marks, numbers, at('6:17'), going)).toEqual([]);
  });

  it('a loop\u2019s second time past a stop fills a wait (GPTC R-BMX at stop 3, weekday 6\u20139 AM)', () => {
    const own = at('6:20 7:35 8:05 8:35 8:47'), again = new Map([[at('5:20')[0], at('6:50')[0]], [at('6:20')[0], at('7:50')[0]]]);
    const trips = new Map([...at('5:20'), ...own].map(m => [`t${m}`, [{ stopId: 's', minutes: m, seq: 1 }, { stopId: 'mid', minutes: m + 5, seq: 2 }, ...(again.has(m) ? [{ stopId: 's', minutes: again.get(m)!, seq: 3 }] : []), { stopId: 'end', minutes: m + 99, seq: 4, final: true }]]));
    const secondCalls = createSameSignDepartures(new Map([['g', trips]]), () => 'Metro Center', () => new Map([['s', 'station'], ['mid', 'station']]))('g', 'Metro Center', 's', [...at('5:20'), ...own])[6];
    expect(secondCalls).toEqual(at('6:50 7:50'));
    const marks = unevenPeriods(own, [{ amPeak: 30 }], own);
    expect(marks.amPeak).toMatchObject({ longest: 75 });
    expect(longestWaitFilled(marks, own, secondCalls)).toEqual(['amPeak']);
    expect(longestWaitFilled(marks, own, [])).toEqual([]);
    expect(longestWaitFilled(marks, own, at('8:20'))).toEqual([]);
  });

  it('a bus whose sign is in other capitals fills a wait, and never gives a range (Dayton 01 at stop 1, Sunday midday)', () => {
    const bus = (minutes: number) => [{ stopId: 's', minutes, seq: 1 }, { stopId: 'last', minutes: minutes + 9, seq: 2, final: true }];
    const capitals = at('9:35 10:19 11:33 12:19 13:02 13:32 14:28'), visits = new Map([['g', new Map([...capitals, 656].map(m => [m === 656 ? 'small' : `c${m}`, bus(m)]))]]);
    const [every, endingHere, otherSigns, , , , leftOut] = createSameSignDepartures(visits, key => (key === 'small' ? 'Drexel' : 'DREXEL'), () => new Map())('g', 'DREXEL', 's', capitals);
    expect([every, leftOut]).toEqual([capitals, at('10:56')]);
    const marks = unevenPeriods(capitals, [{ midday: 45 }], every, endingHere, otherSigns);
    expect(marks.midday).toMatchObject({ longest: 74 });
    expect(longestWaitFilled(marks, capitals, leftOut)).toEqual(['midday']);
    // A "Drexel" bus in another wait leaves the longest as it is: the range stays.
    expect(longestWaitFilled(marks, capitals, at('12:40'))).toEqual([]);
  });

  it('two rows under one sign keep the number that counts both rows\u2019 trains (CTA Green Line to Harlem at 40030, weekday 7\u201311 PM)', () => {
    // Each southern branch sends a train every 20 minutes, ten minutes apart: every 10 to Harlem, never "12 trips".
    const branches = [at('19:00 19:20 19:40 20:00 20:20 20:40 21:00 21:20 21:40 22:00 22:20 22:40'), at('19:10 19:30 19:50 20:10 20:30 20:50 21:10 21:30 21:50 22:10 22:30 22:50')];
    const shown = (rows: number[][]) => {
      const features = rows.map((trains, i) => ({ type: 'Feature', geometry: { type: 'LineString' }, properties: {
        routeId: 'G', routeShortName: 'G', agencySlug: 'cta', day: 'Weekday', directionId: 1, headsign: 'Harlem-Green', stretchRole: 'tail', stretchIndex: i,
        stopOrder: ['s', 'end'], stopHeadways: { s: 10 }, stopPeriodHeadways: { s: { evening: 10 } }, headwayByPeriod: { evening: 20 },
        stopOwnDepartures: { s: { evening: trains.length } }, stopOwnPeriodHeadways: { s: { evening: 20 } }, departuresByHour: { 19: 3, 20: 3, 21: 3, 22: 3 },
        stopUneven: { s: { own: unevenPeriods(trains, [{ evening: 10 }]) } },
      } }));
      const [route] = buildStopRoutes({ siblingIdsByAgency: { cta: new Set(['s']) }, routesByAgency: { cta: new Set(['G']) },
        layers: { cta: { type: 'FeatureCollection', features } } as never, day: 'Weekday', period: 'evening', branchReadings: true });
      expect(route.branches).toHaveLength(1);
      return [stopRowRangeLow(route.branches[0], 'evening'), stopRowHeadway(route.branches[0], 'evening')];
    };
    expect(unevenPeriods(branches[0], [{ evening: 10 }]).evening).toBeDefined();
    expect(shown(branches)).toEqual([null, 10]);
  });

  it('leaves a range the stop\u2019s combined figure already gives', () => {
    expect(line(HAMILTON, 'amPeak', { pooled: 23, low: 13 }).shown).toEqual([13, 23]);
  });

  it.each<[string, string, PeriodKey]>(STEADY)('legitimate: %s keeps its number', (_, times, period) => {
    const buses = at(times);
    expect(unevenPeriods(buses, [computePeriodHeadways(buses)])).toEqual({});
    expect(line(buses, period).shown).toEqual([null, computePeriodHeadways(buses)[period]]);
  });

  it('marks nothing from 2 to 6 AM', () => {
    expect(unevenPeriods(at('2:05 2:10 2:15 5:40'), [])).toEqual({});
  });

  it('tests the waits before rounding: 12.5 shows as 13, and 20.5 minutes passes for 13 but not for 12.5', () => {
    // Waits of 12.5 minutes and one of 20.5: the average is 13.6.
    const buses = [550, 562.5, 575, 587.5, 608, 620.5, 633, 645.5, 658];
    expect(unevenPeriods(buses, [computePeriodHeadways(buses)]).midday).toEqual({ low: 13, longest: 21, upTo: 13 });
    expect(line(buses, 'midday').shown).toEqual([13, 21]);
  });

  const row = (more: object) => ({ rKey: '41', headsign: null, directionId: 0, service: { value: 14, byPeriod: { midday: 14 } }, rowHeadway: 14, marks: { own: { midday: { low: 13, longest: 21, upTo: 14 } } }, ...more }) as unknown as StopBranch & UnevenMarks;
  const tested = (more: object) => { const r = row(more); testStopRows([r], 'midday'); return r.uneven; };

  it('a line shows its number only where that number passes', () => {
    expect(tested({})).toEqual({ low: 14, longest: 21 });
    expect(tested({ marks: { own: { midday: { low: 13, longest: 21, upTo: 13 } } } })).toBeUndefined();
  });

  it('leaves lines with words and lines that already give a range', () => {
    expect(tested({ periodText: 'every 14 min until 2:10 PM' })).toBeUndefined();
    expect(tested({ rangeLow: 8 })).toBeUndefined();
  });

  // Strategy, 2026-12-30: "Where the saved row leaves out buses under the line's own sign that leave the stop that day, the line's range and its evenness are
  // read from all of them. If the full list doesn't hold every bus of the saved row, the line keeps today's number."
  it('both ends of the range come from every train under the sign (Red Line to Alewife at Andrew, Saturday after 11 PM)', () => {
    const trains = at('23:05 23:11 23:17 23:23 23:29 23:35 23:41 23:47 23:53 24:00 24:06 24:13 24:20 24:27 24:34 24:40 24:59 25:10 25:28 25:39'), saved = trains.filter((_, i) => i % 2 === 0 || i > 16);
    expect(unevenPeriods(saved, [{ late: 13 }]).late!.longest).toBeGreaterThan(19);
    const mark = unevenPeriods(saved, [{ late: 13 }], trains).late!, row = { rKey: 'Red', headsign: 'Alewife', directionId: 1, service: { value: 13, byPeriod: { late: 13 } }, rowHeadway: 13, tripsText: '12 trips from 11 PM – 2 AM', marks: { own: { late: mark } } } as unknown as StopBranch & UnevenMarks;
    testStopRows([row], 'late');
    expect([mark.longest, row.uneven]).toEqual([19, { low: 13, longest: 19 }]);
    // One saved train that the list lacks: another day's timetable, so no range.
    expect(unevenPeriods([...saved, 24 * 60 + 50], [{ late: 13 }], trains).late).toBeUndefined();
  });

  it('another weekday\u2019s buses under the same sign leave today\u2019s number', () => {
    // CTA 60 to Cicero & 24th at 18123, after 11 PM: 12:42 and 1:12 on the day the line was read, 12:23, 12:43 and 1:13 on another weekday.
    const own = at('22:54 23:14 23:34 24:42 25:12'), another = at('22:54 23:14 23:34 24:23 24:43 25:13');
    expect(unevenPeriods(own, [{ late: 39 }]).late).toBeDefined();
    expect(unevenPeriods(own, [{ late: 39 }], another)).toEqual({});
    expect(unevenPeriods(own, [{ late: 39 }], [...own, 24 * 60 + 23])).not.toEqual(unevenPeriods(own, [{ late: 39 }]));
  });

  it('the figure live gaps are judged against reads as it did', () => {
    expect(line(HAMILTON, 'amPeak').together).toBe(line(HAMILTON, 'amPeak', { marked: false }).together);
    expect(line(HAMILTON, 'amPeak').together).toBe(13);
  });

  it('goes in the stop-times file, off the row', () => {
    const { file, properties } = line(HAMILTON, 'amPeak');
    expect(properties.stopUneven).toBeUndefined();
    expect(Object.values(file.uneven!)).toEqual([{ own: { amPeak: { '13-23': '0' } } }]);
  });

  it('packs neighbouring stops together and reads each one back', () => {
    const order = ['a', 'b', 'c', 'd', 'e'], mark = (low: number, upTo?: number) => ({ own: { midday: { low, longest: 60, ...(upTo ? { upTo } : {}) } } });
    const stops = { a: mark(30), b: mark(30), c: mark(20, 37), e: mark(30), platform: mark(30) };
    const packed = packUneven(stops, order);
    expect(packed).toEqual({ own: { midday: { '30-60': '0-1,4,=platform', '20-60<37': '2' } } });
    expect(unevenAt(packed, order, [...order, 'platform'])).toEqual(stops);
    expect(unevenAt(packed, order, ['d'])).toBeUndefined();
  });
});

// From a saved feed to the stop-times file: NJ Transit 40 to North Arlington, weekday 3–7 PM, waits up to an hour.
describe('the build marks real uneven stops (CIV-7566)', () => {
  it('NJ Transit 40 at stop 2031', async () => {
    const dir = resolve(__dirname, 'fixtures/njt-40-irregular-pool'), zip = new JSZip();
    for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
    const { geojson } = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'njt' });
    const features = JSON.parse(geojson).features, file = extractStopEdges(features);
    expect(JSON.stringify(features)).not.toContain('stopUneven');
    const rows = attachStopEdges(features as Array<{ properties: Record<string, any> }>, file, ['2031']);
    const row = rows.find(f => f.properties.headsign === 'NORTH ARLINGTON' && f.properties.day === 'Weekday' && f.properties.stopUneven);
    expect(row?.properties.stopUneven['2031'].own.pmPeak).toEqual({ low: 37, longest: 60, upTo: 37 });
  }, 60_000);

  it.each(FROM_IRREGULAR)('%s: "every %i" stays only where the longest wait fits it', (_line, number, buses, period) => {
    const times = at(buses), longest = Math.max(...times.slice(1).map((m, i) => m - times[i]));
    expect(line(times, period, { marked: false }).shown).toEqual([null, number]);
    // The shared limit: 1.6 times the number.
    expect(line(times, period).shown).toEqual(longest > number * 1.6 ? [expect.any(Number), longest] : [null, number]);
  });

  // Shaped on CTA 49 at 8226: Monday has early buses of its own (Sunday night's), Tuesday to Saturday share others.
  it.each([['1111100', '0111110', '1000000', 30], ['1111100', '0111110', '0111110', 30]])('a weekday evening runs on into the next morning (%s, %s, %s)', async (evening, morning, monday, longest) => {
    const zip = new JSZip(), hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
    const trips: string[] = [], times: string[] = [];
    const run = (service: string, list: string) => at(list).forEach(m => {
      const id = `${service}-${m}`;
      trips.push(`r,${service},${id},Western Terminal,0,sh`);
      ['a', 'b', 'c'].forEach((stop, i) => times.push(`${id},${hhmm(m + i * 5)},${hhmm(m + i * 5)},${stop},${i + 1}`));
    });
    run('day', '7:00 8:00 9:00 10:00 11:00 12:00 13:00 14:00 15:00 16:00 17:00 18:00 19:00 20:00 21:00 22:00 23:04 23:19 23:34 23:49 24:04 24:19');
    run('tue', '0:38 1:06 1:36');
    if (monday === '1000000') run('mon', '0:41 1:08 1:36');
    const days = (id: string, mask: string) => `${id},${[...mask].join(',')},20261201,20270228`;
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\nx,X,http://x.example,America/Chicago\n');
    zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\nr,x,49,Western,3\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\na,A,41.80,-87.68\nb,B,41.82,-87.68\nc,C,41.84,-87.68\n');
    zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,41.80,-87.68,1\nsh,41.82,-87.68,2\nsh,41.84,-87.68,3\n');
    zip.file('calendar.txt', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', days('day', evening), days('tue', morning), days('mon', monday)].join('\n'));
    zip.file('trips.txt', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...trips].join('\n'));
    zip.file('stop_times.txt', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...times].join('\n'));
    const { geojson } = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'x' });
    const features = JSON.parse(geojson).features, file = extractStopEdges(features);
    const rows = attachStopEdges(features as Array<{ properties: Record<string, any> }>, file, ['a']);
    expect(rows.find(f => f.properties.day === 'Weekday' && f.properties.stopUneven)?.properties.stopUneven.a.own.late).toMatchObject({ longest });
  }, 60_000);
});
