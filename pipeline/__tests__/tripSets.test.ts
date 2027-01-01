import { readdirSync, readFileSync } from 'node:fs';
import { fixtureSameNameRoutes } from './fixtureAgencyNames';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { hasNightServiceAtShapeEndpoints } from '../terminalReadings';
import { nightServiceDepartureTimes } from '../headway-utils';
import { routePassesHeadwayFilter } from '../../shared/routeHeadwayFilter';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { isLimitedService } from '../../shared/irregularRoutes';
import { decodeStopRuns } from '../../shared/stopRuns';
import { rollupDirection, rollupRoute } from '../tripSetRollups';
import { stopPeriodValues, type DirectionStretches, type DirectionTrip, type NextMorning, type NightHandover, type Stretch } from '../tripSets';
import { stampStretchShadow } from '../tripSetShadow';
import { directionNightValue, directionNightVerdict, nightServicePasses, stretchNight } from '../stretchNight';
import { directionStretches } from '../stretchDirections';
import { encodeStopRuns, stretchMetaPeriods, stretchFilterValue, stretchPeriods, tailNotThrough } from '../stretchPeriods';

// Frequency focus step 3 (`_reports/step3-tripsets-spec.md`): the direction trip-set selector, in
// shadow. Expected values are the GTFS oracle's (scripts/handcheck/stretch-departures.py --at mid
// --tails, `_reports/frequency-oracle-expected.md`, "Re-run at the middle stop"), never the code's.
// Fixtures cut from `Atlas-worktrees/_feeds` are listed in fixtures/STRETCH-FIXTURES.md.

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) if (file.endsWith('.txt')) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

type Run = { rows: any[]; stretches: ReadonlyMap<string, DirectionStretches>; stopDepsByGroup: ReadonlyMap<string, ReadonlyMap<string, readonly number[]>> };
const runs = new Map<string, Promise<Run>>();
function run(name: string, slug = name.split('-')[0]): Promise<Run> {
  if (!runs.has(name)) {
    runs.set(name, (async () => {
      let captured: Omit<Run, 'rows'> | null = null;
      const result = await processGtfsBuffer(await fixtureZip(name), undefined, { slug, sameNameRoutes: fixtureSameNameRoutes(name), onStretches: input => { captured = input; } });
      const rows = JSON.parse(result.geojson).features.map((f: any) => f.properties).filter((p: any) => p.stopId == null);
      return { rows, ...captured! };
    })());
  }
  return runs.get(name)!;
}
const row = (r: Run, route: string, day: string, dir = 0) =>
  r.rows.find(p => p.routeShortName === route && p.day === day && p.directionId === dir);
const mainValue = (r: Run, key: string, period: string) => rollupDirection(r.stretches.get(key)!)!.period[period as 'midday'].mainValue;

// #1272: each fixture test processes a GTFS cut, which can pass vitest's 5 s default under load
// (CTA 77 in a publish run); the NYC night tests already took 30 s.
vi.setConfig({ testTimeout: 30_000 });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T12:00:00') });
});
afterAll(() => {
  vi.useRealTimers();
});

describe('tails: the shared-stretch test (5 stops, 1 km)', () => {
  // Two regular patterns on one trunk; pattern B runs on past the trunk's end for `extra` stops.
  const trips = (extra: number, spacingKm: number): { trips: DirectionTrip[]; coord: (id: string) => [number, number] | undefined } => {
    const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
    const tail = Array.from({ length: extra }, (_, i) => `x${i}`);
    const coords = new Map<string, [number, number]>();
    trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
    // Latitude degrees: 1 km is about 0.009.
    tail.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * spacingKm * 0.009, -79.4]));
    const out: DirectionTrip[] = [];
    // Both patterns run every 10 through midday (09:00-15:00), so both are regular.
    for (let n = 0; n < 36; n++) {
      out.push({ tripId: `a${n}`, visits: trunk.map((stopId, i) => ({ stopId, minutes: 540 + n * 10 + i })) });
      out.push({ tripId: `b${n}`, visits: [...trunk, ...tail].map((stopId, i) => ({ stopId, minutes: 545 + n * 10 + i })) });
    }
    return { trips: out, coord: id => coords.get(id) };
  };
  it('5 stops over 1.2 km is a tail', () => {
    const { trips: t, coord } = trips(5, 0.3);
    expect(directionStretches('k', t, coord).tails.map(s => s.stops.length)).toEqual([5]);
  });
  it('5 stops over 0.9 km is not (TTC 507 Marine Parade cut short)', () => {
    const { trips: t, coord } = trips(5, 0.22);
    expect(directionStretches('k', t, coord).tails).toEqual([]);
  });
  it('4 stops over 1.25 km is not (TTC 29 dir 0 branches)', () => {
    const { trips: t, coord } = trips(4, 0.42);
    expect(directionStretches('k', t, coord).tails).toEqual([]);
  });
  it('a pattern that does not run steadily through any period is a variant: no tail, its trips count where they serve', () => {
    // Pattern B runs 3 trips at 10:00-10:20 only: part of a period, not through it.
    const { trips: t, coord } = trips(6, 0.5);
    const fewB = t.filter(trip => trip.tripId.startsWith('a') || ['b6', 'b7', 'b8'].includes(trip.tripId));
    const d = directionStretches('k', fewB, coord);
    expect(d.regularPatternCount).toBe(1);
    expect(d.tails).toEqual([]);
    expect(d.variantTripCount).toBe(3);
    expect(d.main!.tripCount).toBe(39);
  });

  it('a branch with a small share of trips that runs steadily all day is regular, and its run is a tail', () => {
    // Pattern B every 30 through midday (12 trips) beside A every 10 (36): a quarter of the trips, steady.
    const { trips: t, coord } = trips(6, 0.5);
    const sparseB = t.filter(trip => trip.tripId.startsWith('a') || (trip.tripId.startsWith('b') && Number(trip.tripId.slice(1)) % 3 === 0));
    const d = directionStretches('k', sparseB, coord);
    expect(d.regularPatternCount).toBe(2);
    expect(d.tails.map(s => s.stops.length)).toEqual([6]);
  });

  it('regular patterns that share no stop: the busiest is the main stretch, the other a tail (TTC 25 at Don Mills Station)', () => {
    const coords = new Map<string, [number, number]>();
    const south = Array.from({ length: 8 }, (_, i) => `s${i}`);
    const north = Array.from({ length: 6 }, (_, i) => `n${i}`);
    south.forEach((id, i) => coords.set(id, [43.6 + i * 0.005, -79.4]));
    north.forEach((id, i) => coords.set(id, [43.7 + i * 0.005, -79.4]));
    const out: DirectionTrip[] = [];
    for (let n = 0; n < 36; n++) out.push({ tripId: `s${n}`, visits: south.map((stopId, i) => ({ stopId, minutes: 540 + n * 10 + i })) });
    for (let n = 0; n < 24; n++) out.push({ tripId: `n${n}`, visits: north.map((stopId, i) => ({ stopId, minutes: 545 + n * 15 + i })) });
    const d = directionStretches('k', out, id => coords.get(id));
    expect(d.main!.stops).toEqual(south);
    expect(d.tails.map(s => s.stops)).toEqual([north]);
  });
});

describe('trip membership matches stopDepsByGroup (spec section 1)', () => {
  it.each(['ttc-29-weekday', 'ttc-94-weekday', 'ttc-507-weekday', 'ttc-63-weekday'])('%s: every main stretch reads the same departures as the direction map at its stop', async name => {
    const r = await run(name);
    let checked = 0;
    for (const [key, d] of r.stretches) {
      if (!d.main) continue;
      const map = [...new Set(r.stopDepsByGroup.get(key)?.get(d.main.refStop) ?? [])].sort((a, b) => a - b);
      expect([...d.main.times], key).toEqual(map);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('route values from the selector (shadow fields)', () => {
  it('TTC 507 Weekday midday: the Marine Parade tail sets the route, every 8-25', async () => {
    const r = await run('ttc-507-weekday');
    expect(mainValue(r, '507::0::Weekday', 'midday')).toBe(7);
    expect(mainValue(r, '507::1::Weekday', 'midday')).toBe(8);
    const tail = r.stretches.get('507::1::Weekday')!.tails.find(t => t.stops.length === 6)!;
    expect(tail.refStop).toBe('14544');
    expect(row(r, '507', 'Weekday', 1).stretchPeriodHeadway.midday).toBe(25);
    expect(row(r, '507', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(25);
    expect(row(r, '507', 'Weekday').stretchPeriodRange.midday).toEqual([8, 25]);
  });

  it('TTC 134 Weekday midday: time-of-day variants fold into the main stretch, every 15', async () => {
    const r = await run('ttc-134-weekday');
    for (const dir of [0, 1]) expect(row(r, '134', 'Weekday', dir).stretchPeriodHeadway.midday).toBe(15);
    expect(row(r, '134', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(15);
    expect(row(r, '134', 'Weekday').stretchPeriodRange.midday).toBeNull();
    expect(row(r, '134', 'Weekday').stretchPeriodCoverage.midday).toBeLessThanOrEqual(60);
  });

  it('TTC 123 Weekday midday: the 2-trip West Mall row never sets the route; branches every 23', async () => {
    const r = await run('ttc-123-weekday');
    expect(mainValue(r, '123::0::Weekday', 'midday')).toBe(11);
    expect(mainValue(r, '123::1::Weekday', 'midday')).toBe(10);
    expect(row(r, '123', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(23);
    expect(row(r, '123', 'Weekday').stretchPeriodRange.midday).toEqual([11, 23]);
  });

  it('TTC 102 Weekday midday: main every 5; the Major Mackenzie branch (102D, 18% of trips, every 30 all day) sets the route at 30', async () => {
    // 102D runs steadily all day, so it is regular despite its share and its own run is a tail.
    const r = await run('ttc-102-weekday');
    // #1142: the main stretch runs a 5, 5, 10 cycle at midday, so it reads its longest wait (13 and
    // 14) with a typical gap of 5; the branch still sets the route at 30.
    expect(mainValue(r, '102::0::Weekday', 'midday')).toBe(13);
    expect(mainValue(r, '102::1::Weekday', 'midday')).toBe(14);
    expect(rollupDirection(r.stretches.get('102::0::Weekday')!)!.period.midday.typical).toBeNull();
    expect(row(r, '102', 'Weekday', 1).stretchPeriodHeadway.midday).toBe(30);
    expect(row(r, '102', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(30);
    expect(row(r, '102', 'Weekday').stretchPeriodRange.midday).toEqual([5, 30]);
  });

  it('TTC 29 Weekday midday: converging origins form no tail in either direction, every 8', async () => {
    // The spec expected one dir 1 tail (5 stops, 1.55 km); the oracle on this feed finds none in
    // either direction (main stretches of 45 and 44 stops, every 8 at the middle stop).
    const r = await run('ttc-29-weekday');
    expect(r.stretches.get('29::0::Weekday')!.tails).toEqual([]);
    expect(r.stretches.get('29::1::Weekday')!.tails).toEqual([]);
    expect(row(r, '29', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(8);
    expect(row(r, '29', 'Weekday').stretchPeriodRange.midday).toBeNull();
  });

  it('TTC 94 Weekday midday: main every 10, the Harbord tail every 20', async () => {
    const r = await run('ttc-94-weekday');
    expect(mainValue(r, '94::0::Weekday', 'midday')).toBe(10);
    expect(row(r, '94', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(20);
    expect(row(r, '94', 'Weekday').stretchPeriodRange.midday).toEqual([10, 20]);
  });

  it.each([['ttc-63-weekday', 'Weekday', 7], ['ttc-63-saturday', 'Saturday', 5]] as const)('TTC 63 %s: two trips joined at Ossington still share their stop; the halves are tails', async (name, day, every) => {
    // TTC 63 runs each direction as two trips chained at Ossington Station. A chained trip's end
    // is not a departure, but it is on the pattern, so the halves share Ossington (main stretch)
    // and each half is a tail: oracle Oakwood 7/10 and Queen at Shaw 7/10 (dir 0), Oakwood 7/9
    // and Ossington at Argyle 7/7 (dir 1) on weekdays; Saturday's tails run 62-69 midday trips
    // each (every 5).
    const r = await run(name);
    for (const [dir, ossington] of [[0, '14746'], [1, '14743']] as const) {
      const d = r.stretches.get(`63::${dir}::${day}`)!;
      expect(d.main?.refStop).toBe(ossington);
      expect(d.tails).toHaveLength(2);
    }
    expect(row(r, '63', day).stretchRoutePeriodHeadway.midday).toBe(every);
  });

  it('TTC 300 Weekday night dir 1: with no shared stop, the trunk (most stop visits) is main, not the 2-stop Pearson hop', async () => {
    const r = await run('ttc-300-weekday-night');
    const d = r.stretches.get('300::1::Weekday')!;
    expect(d.main!.stops.length).toBeGreaterThan(100);
    expect(d.main!.refStop).not.toBe('14278');
  });

  it('TTC 25 Weekday late: the north half (25C, no stop shared with 25B) is a tail; it runs every 6 with one 15-minute gap', async () => {
    // 25B (Broadview - Don Mills Station) and 25C (Don Mills Station - Steeles) share no stop, so
    // the busier 25B is the main stretch and 25C's run is a tail. Oracle at the north stop
    // (Don Mills Rd at Seneca Hill, 1968), 23:00-26:00: 27 departures, every 6, max gap 15 (25:31-25:46).
    const r = await run('ttc-25-weekday');
    const d = r.stretches.get('25::0::Weekday')!;
    expect(d.tails.map(t => t.stops.length)).toEqual([14]);
    expect(d.tails[0].refStop).toBe('1968');
    const tail = stretchPeriods(d.tails[0]).late;
    expect([tail.value, tail.coverage]).toEqual([6, 15]);
    expect(row(r, '25', 'Weekday').stretchRoutePeriodHeadway.late).toBe(6);
  });

  it('SEPTA 66 Weekday midday: the City Line branch past Primrose runs every 20 and sets the route', async () => {
    // Oracle at the middle stop: main every 10 (max 10-11); tail Frankford Av & Primrose St
    // (12 stops, 86 trips) every 20, max 21.
    const r = await run('septa-66-weekday');
    const tail = r.stretches.get('66::1::Weekday')!.tails.find(t => t.refStop === '21872')!;
    expect(stretchPeriods(tail).midday.value).toBe(20);
    expect(row(r, '66', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(20);
    expect(row(r, '66', 'Weekday').stretchPeriodRange.midday).toEqual([10, 20]);
  });

  it('TransLink 044 Weekday AM: the 3-trip Dundarave Express is limited (#720), never a branch', async () => {
    const r = await run('translink-044-weekday', 'translink');
    for (const dir of [0, 1]) {
      const d = r.stretches.get(`044::${dir}::Weekday`)!;
      expect(d.regularPatternCount).toBe(1);
      // CIV-4405: only a thin end part may split off (a thin tail never votes); the express is still no branch.
      expect(d.tails.filter(t => !t.thin)).toEqual([]);
      expect(d.variantTripCount).toBe(3);
    }
  });

  it('CTA 93 Sunday evening: a 7-trip short turn does not shape the main stretch, so the route has no evening service', async () => {
    // Oracle at the full route's middle stop (California & Lincoln): direction 1's last evening
    // bus is 19:42, before the 21:00 midpoint; the evening trips run only Logan Square - Foster.
    const r = await run('cta-93-sunday');
    expect(r.stretches.get('93::1::Sunday')!.main!.stops.length).toBeGreaterThan(70);
    expect(row(r, '93', 'Sunday').routeFilterHeadwayByPeriod.evening).toBeNull();
  });

  it('CTA 36 Saturday PM: every 12, not the #602 29', async () => {
    const r = await run('cta-36-saturday');
    expect(row(r, '36', 'Saturday').stretchRoutePeriodHeadway.pmPeak).toBe(12);
    expect(row(r, '36', 'Saturday').stretchPeriodCoverage.pmPeak).not.toBe(85);
  });

  it('LA Metro 51 Weekday AM: two regular tails set the route at 24, so it fails every 20 (D1)', async () => {
    const r = await run('lacmta-51-weekday');
    expect(row(r, '51', 'Weekday').stretchRoutePeriodHeadway.amPeak).toBe(24);
    expect(row(r, '51', 'Weekday').stretchRoutePeriodHeadway.amPeak).toBeGreaterThan(20);
    expect(row(r, '51', 'Weekday').stretchPeriodRange.amPeak).toEqual([8, 24]);
  });

  it('TTC 505 Weekday midday: the Broadview short turns are variants, not tails; every 6', async () => {
    const r = await run('ttc-505-weekday');
    for (const dir of [0, 1]) {
      const d = r.stretches.get(`505::${dir}::Weekday`)!;
      expect(d.regularPatternCount).toBe(1);
      expect(d.tails).toEqual([]);
    }
    expect(row(r, '505', 'Weekday').stretchRoutePeriodHeadway.midday).toBe(6);
    expect(row(r, '505', 'Weekday').stretchPeriodRange.midday).toBeNull();
  });

  it('MBTA 436 Weekday PM: at the middle stop dir 0 waits 69, so the route does not meet every 60 there', async () => {
    // Step 2a read the route's PM full-window wait as 57 (passes every 60). The middle-stop wait
    // is 69: the step 2a value is a pattern's own, not the direction's at its middle stop.
    const r = await run('mbta-436-weekday');
    expect(row(r, '436', 'Weekday').stretchPeriodCoverage.pmPeak).toBe(69);
  });
});

describe('night from the selector (D2, D3, D7: 2-5am at the middle stop)', () => {
  it('TTC 320 Weekday: passes every 30 and every 60', async () => {
    const r = await run('ttc-320-weekday-night');
    expect([row(r, '320', 'Weekday').stretchNight30, row(r, '320', 'Weekday').stretchNight60]).toEqual([true, true]);
  });
  it('TTC 301 Weekday: passes both on the fallback stretch (its regular patterns share no stop westbound)', async () => {
    const r = await run('ttc-301-weekday-night');
    expect([row(r, '301', 'Weekday').stretchNight30, row(r, '301', 'Weekday').stretchNight60]).toEqual([true, true]);
  });
  it('TTC 337 and 373 Weekday: every 30 after a first bus past 2:30, so they pass every 30 and every 60 (CIV-1198)', async () => {
    // Before CIV-1198 the 31- and 44-minute waits for the first night bus failed every 30.
    const r = await run('ttc-337-373-night');
    for (const route of ['337', '373']) {
      expect([row(r, route, 'Weekday').stretchNight30, row(r, route, 'Weekday').stretchNight60], route).toEqual([true, true]);
    }
  });
  it('TTC 300 Weekday: the Bloor trunk every 8 and its Danforth Rd branch every 15 from 2:39 pass every 30 (CIV-1198)', async () => {
    const r = await run('ttc-300-weekday-night');
    expect([row(r, '300', 'Weekday').stretchNight30, row(r, '300', 'Weekday').stretchNight60]).toEqual([true, true]);
  });
  it('TTC 320 Sunday: passes both', async () => {
    const r = await run('ttc-320-sunday-night');
    expect([row(r, '320', 'Sunday').stretchNight30, row(r, '320', 'Sunday').stretchNight60]).toEqual([true, true]);
  });
});

describe('night edges: the wait for the first and after the last night bus (CIV-1198, Ryan 2026-10-30)', () => {
  const hm = (h: number, m: number) => h * 60 + m;
  const every = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  const stretch = (nightTimes: number[]) => ({ kind: 'tail', stops: ['a'], refStop: 'a', lengthKm: 6, times: nightTimes, nightTimes, tripCount: nightTimes.length }) as Stretch;
  it("TTC 300's Danforth Rd branch: every 15 from its first bus at 2:39 passes every 30", () => {
    expect(stretchNight(stretch(every(hm(26, 39), hm(29, 24), 15)), 30)).toBe(true);
  });
  it('a real gap between night buses still fails every 30 (TTC 352 northbound, 38 minutes)', () => {
    expect(stretchNight(stretch([...every(hm(26, 9), hm(27, 39), 30), hm(28, 17), hm(28, 47)]), 30)).toBe(false);
  });
  it('day service starting at 4:30 never passes as night service, at 30 or 60', () => {
    const day = stretch(every(hm(28, 30), hm(30, 0), 15));
    expect([stretchNight(day, 30), stretchNight(day, 60)]).toEqual([false, false]);
  });
  it('day service whose first trip is after 3:00 still fails, even every 30 after it (#1322: RTD A Line from 3:00)', () => {
    const nightTimes = every(hm(27, 5), hm(29, 5), 30);
    const day = { ...stretch(nightTimes), times: [...nightTimes, ...every(hm(6, 0), hm(22, 0), 30)] } as Stretch;
    expect([stretchNight(day, 30), stretchNight(day, 60)]).toEqual([false, false]);
  });
  it('#1322: a night-only stretch whose first bus reaches it after 3:00 passes on its gaps alone (TTC 339 at Malvern from 3:03)', () => {
    expect(stretchNight(stretch(every(hm(27, 5), hm(29, 5), 30)), 30)).toBe(true);
    expect(stretchNight(stretch(every(hm(27, 3), hm(29, 23), 20)), 30)).toBe(true);
    // Its gaps still count: every 45 fails every 30.
    expect(stretchNight(stretch(every(hm(27, 0), hm(29, 15), 45)), 30)).toBe(false);
    // A stray daytime trip or two does not make it day service (TTC 353 has one).
    expect(stretchNight({ ...stretch(every(hm(27, 6), hm(29, 6), 30)), times: [...every(hm(27, 6), hm(29, 6), 30), hm(14, 0)] } as Stretch, 30)).toBe(true);
  });
  it('a stretch that stops before 3:30 keeps both edges at the grade', () => {
    expect(stretchNight(stretch(every(hm(26, 0), hm(27, 20), 20)), 60)).toBe(false);
  });
  it('CIV-1331: a night-only route that stops at 3:45 does not run through the night: only the wait before its first bus is exempt', () => {
    expect([30, 60, 90].map(g => stretchNight(stretch(every(hm(26, 30), hm(27, 45), 15)), g))).toEqual([false, false, false]);
    expect(stretchNight(stretch(every(hm(27, 3), hm(27, 53), 10)), 90)).toBe(false);
    expect(stretchNight(stretch(every(hm(27, 3), hm(29, 3), 20)), 30)).toBe(true);
  });
  it('CIV-1332 (Ryan, 2026-11-03): a night-only route that ends around 4 AM counts when daytime buses start within 90 minutes of its last trip', () => {
    const ends357 = every(hm(26, 7), hm(27, 57), 20);
    const startsAt = (first: number) => (last: number) => first > last && first <= last + 90;
    // Day service from 4:30 nearby: covered all night.
    expect(nightServicePasses(ends357, ends357, 90, startsAt(hm(28, 30)))).toBe(true);
    // Nothing until 6:00, 123 minutes after its last bus: a long gap still fails.
    expect(nightServicePasses(ends357, ends357, 90, startsAt(hm(30, 0)))).toBe(false);
    // No handover information: the wait counts.
    expect(nightServicePasses(ends357, ends357, 90)).toBe(false);
    // Day service is never helped by it: RTD 45 (last bus 0:34, then 3:05) still fails.
    const day = [...every(hm(6, 0), hm(22, 0), 30), hm(24, 34), hm(27, 5), ...every(hm(28, 5), hm(30, 35), 30)];
    expect(nightServicePasses(day, day, 90, () => true)).toBe(false);
  });
  it('CIV-1331 final review: day service edges are real gaps, from the bus before and to the bus after', () => {
    const dayTimes = every(hm(6, 0), hm(23, 0), 20);
    const withNight = (night: number[]) => { const times = [...dayTimes, ...night]; return { times, nightTimes: nightServiceDepartureTimes(times) }; };
    // Last bus 0:34 (written 24:34), next 2:58: 144 minutes with nobody served.
    for (const firstAt of [hm(26, 55), hm(26, 58), hm(27, 0)]) {
      const s = withNight([hm(24, 4), hm(24, 34), ...every(firstAt, hm(29, 30), 30)]);
      expect([60, 90].map(g => nightServicePasses(s.times, s.nightTimes, g)), `${firstAt}`).toEqual([false, false]);
    }
    // The same in the morning's own notation (RTD: 3:00 written as 03:00 on the morning's day).
    const plain = withNight([hm(24, 34), ...every(hm(3, 0), hm(5, 30), 30)]);
    expect(nightServicePasses(plain.times, plain.nightTimes, 90)).toBe(false);
    // Last bus in the window 4:00, next 6:30.
    const late = withNight([...every(hm(23, 20), hm(28, 0), 30), hm(30, 30)]);
    expect(nightServicePasses(late.times, late.nightTimes, 90)).toBe(false);
    // Continuous service passes: every 30 from the evening through the morning.
    const allNight = withNight(every(hm(23, 20), hm(30, 0), 30));
    expect(nightServicePasses(allNight.times, allNight.nightTimes, 30)).toBe(true);
  });
  it('CIV-1331: the bus before is the true last departure, whenever it was, in both notations', () => {
    const evening = (end: number) => every(hm(6, 0), end, 20).filter(t => t <= end).concat(end);
    // Past 24:00 on the evening's day: last bus 22:00 (or 21:55), first night bus 3:00 written 27:00, then every 30.
    for (const end of [hm(22, 0), hm(21, 55)]) {
      const times = [...evening(end), ...every(hm(27, 0), hm(30, 0), 30)];
      expect(nightServicePasses(times, nightServiceDepartureTimes(times), 90), `extended ${end}`).toBe(false);
    }
    // The same schedule written on the morning's own day (03:00): the night is the evening's, with the next morning's
    // trips (CIV-1384: the next service day of another type, or the day's own morning).
    for (const end of [hm(22, 0), hm(21, 55)]) {
      const times = [...every(hm(3, 0), hm(6, 0), 30), ...evening(end)];
      expect(nightServicePasses(evening(end), nightServiceDepartureTimes(evening(end)), 90, undefined, [{ times }]), `plain ${end}`).toBe(false);
      // and with no next-day data, the same day type's morning stands in.
      expect(nightServicePasses(times, nightServiceDepartureTimes(times), 90), `plain ${end}, same day type`).toBe(false);
      expect(nightServicePasses(times, nightServiceDepartureTimes(times), 90, undefined, ['own']), `plain ${end}, own`).toBe(false);
    }
    // Continuous evening into the night passes in both notations: last bus 1:30, then 2:00 and every 30.
    const ext = [...evening(hm(22, 0)), ...every(hm(22, 30), hm(30, 0), 30)];
    expect(nightServicePasses(ext, nightServiceDepartureTimes(ext), 30)).toBe(true);
    const morning = every(hm(2, 0), hm(6, 0), 30);
    const lateEvening = [...evening(hm(22, 0)), ...every(hm(22, 30), hm(25, 30), 30)];
    expect(nightServicePasses(lateEvening, nightServiceDepartureTimes(lateEvening), 30, undefined, [{ times: [...morning, ...evening(hm(22, 0))] }])).toBe(true);
    // A night-only stretch whose first bus is exactly 3:30 is early-morning service.
    const at330 = every(hm(27, 30), hm(30, 0), 20);
    expect(nightServicePasses(at330, nightServiceDepartureTimes(at330), 90, () => true)).toBe(false);
  });
  it('CIV-1384 (Ryan, 2026-11-10): a night belongs to the service day it starts on (MiWay 2 and 17)', () => {
    // MiWay 2 at its middle stop: Weekday evenings run past 24:00 to 26:00 on the evening's day, and the morning trips
    // are written from 02:19 every 25 on the morning's own day. Sunday's evening ends at 0:32, so Monday has nobody from
    // 0:32 to 2:19: that gap is in the Sunday service day, so it is Sunday's night, not the weekday's.
    const weekday = [...every(hm(6, 0), hm(23, 25), 25), ...every(hm(23, 50), hm(26, 0), 25), ...every(hm(2, 19), hm(5, 54), 25)];
    const sunday = [...every(hm(7, 0), hm(24, 0), 30), hm(24, 32)];
    const pass = (times: number[], next: NextMorning[] | undefined, g: number) => nightServicePasses(times, nightServiceDepartureTimes(times), g, undefined, next);
    // Monday to Thursday nights: the evening runs into the weekday's own morning trips, every 25 all night. The Friday
    // night here runs on into a Saturday morning written the same way.
    expect([30, 60, 90].map(g => pass(weekday, ['own', { times: weekday }], g))).toEqual([true, true, true]);
    // Sunday's night is Sunday's evening with Monday's (a Weekday's) morning: 107 minutes with nobody, at every grade.
    expect([30, 60, 90].map(g => pass(sunday, [{ times: weekday }], g))).toEqual([false, false, false]);
    // The open point: MiWay's real Saturday starts at 4:40, so Friday's night (Weekday evening to 2:00, then 4:40) has a
    // 160-minute hole, and it starts on a weekday (Ryan's rule taken literally): the weekday fails.
    const saturday = [...every(hm(4, 40), hm(23, 0), 20), ...every(hm(23, 12), hm(26, 10), 22)];
    expect([30, 60, 90].map(g => pass(weekday, ['own', { times: saturday }], g))).toEqual([false, false, false]);
    // Saturday's night (to 2:10, then Sunday from 5:50) is Saturday's to carry.
    expect(pass(saturday, [{ times: [hm(5, 50), ...sunday.filter(t => t >= hm(7, 0))] }], 90)).toBe(false);
  });
  it('CIV-1384: the weekday\'s own night with a hole still fails, whatever the days around it', () => {
    // Weekday evenings stop at 1:00 and the morning-day trips start at 3:30: 150 minutes in the weekday's own night.
    const weekday = [...every(hm(6, 0), hm(25, 0), 30), ...every(hm(3, 30), hm(5, 30), 30)];
    const allNight = [...every(hm(6, 0), hm(23, 30), 30), ...every(hm(24, 0), hm(29, 30), 30), ...every(hm(0, 0), hm(5, 30), 30)];
    const pass = (next: NextMorning[], g: number) => nightServicePasses(weekday, nightServiceDepartureTimes(weekday), g, undefined, next);
    // A Saturday running all night does not carry the Monday to Thursday nights (CIV-1348: no night passes on a
    // better neighbouring day).
    expect([30, 60, 90].map(g => pass(['own', { times: allNight }], g))).toEqual([false, false, false]);
    expect([30, 60, 90].map(g => pass(['own'], g))).toEqual([false, false, false]);
    // Nor does a Sunday evening running all night into the weekday's morning carry the weekday's own nights: it passes
    // Sunday's.
    expect(nightServicePasses(allNight, nightServiceDepartureTimes(allNight), 30, undefined, [{ times: allNight }])).toBe(true);
  });
  it('CIV-1384: Saturday and Sunday read their own evening with the next morning, never their own morning (the night before)', () => {
    // Saturday's own early trips (2:00-5:00, written on Saturday) run after Friday's evening. With Saturday's evening to
    // 2:00 they made a Saturday-into-Saturday night that never happens; Sunday's morning starts at 6:00.
    const saturday = [...every(hm(2, 0), hm(5, 30), 30), ...every(hm(6, 0), hm(26, 0), 30)];
    const sunday = every(hm(6, 0), hm(24, 0), 30);
    const own = nightServicePasses(saturday, nightServiceDepartureTimes(saturday), 60);
    expect(own).toBe(true);
    // Saturday's real night: last bus 2:00, nothing until 6:00.
    expect([30, 60, 90].map(g => nightServicePasses(saturday, nightServiceDepartureTimes(saturday), g, undefined, [{ times: sunday }]))).toEqual([false, false, false]);
    // A stretch's night verdict and Overnight value read the same nights.
    const st = { kind: 'main', stops: ['a'], refStop: 'a', lengthKm: 6, times: saturday, nightTimes: nightServiceDepartureTimes(saturday), tripCount: saturday.length, nextDays: [{ times: sunday }] } as Stretch;
    const dir = { key: 'k', main: st, tails: [], regularPatternCount: 1, variantTripCount: 0 } as DirectionStretches;
    expect([directionNightVerdict(dir, 90), directionNightValue(dir)]).toEqual(['fail', null]);
    // Legitimate: Sunday's morning trips from 2:30 continue Saturday's night, and it passes at 30.
    const sundayOwl = [...every(hm(2, 30), hm(5, 30), 30), ...sunday];
    expect(nightServicePasses(saturday, nightServiceDepartureTimes(saturday), 30, undefined, [{ times: sundayOwl }])).toBe(true);
  });
  it('CIV-1344, CIV-1348 under CIV-1384: each night judged whole on the day it starts, and an empty next morning', () => {
    // CIV-1344: MiWay 3 westbound at Bloor at Riverspray: weekday evening trips run past 24:00 (to 26:37) on the
    // evening's day, morning trips are written from 02:57 on the morning's own day. Sunday's evening ends at 0:22.
    const weekday = [...every(hm(6, 0), hm(23, 0), 30), ...every(hm(23, 7), hm(26, 37), 30), ...every(hm(2, 57), hm(5, 57), 30)];
    const sunday = [...every(hm(7, 0), hm(23, 27), 30), hm(23, 57), hm(24, 22)];
    const pass = (times: number[], next: NextMorning[] | undefined, g: number) => nightServicePasses(times, nightServiceDepartureTimes(times), g, undefined, next);
    // Monday has no bus from 0:22 to 2:57: Sunday's night fails at every grade.
    expect([30, 60, 90].map(g => pass(sunday, [{ times: weekday }], g))).toEqual([false, false, false]);
    // A Sunday evening that runs on past 2:00 closes the gap at 60; at 30 the 35 minutes from its 2:22 bus to the 2:57
    // one is a gap inside the window, over the grade (CIV-1348).
    const lateSunday = [...sunday, ...every(hm(24, 52), hm(26, 22), 30)];
    expect([30, 60].map(g => pass(lateSunday, [{ times: weekday }], g))).toEqual([false, true]);
    // The weekday's own nights pass at 30, as before; without next days its own morning stands in.
    expect(pass(weekday, ['own'], 30)).toBe(true);
    expect(pass(weekday, undefined, 30)).toBe(true);
    // CIV-1348: weekday nights every 30 all night written past 24:00, plus a 4:00 morning-day trip; Sunday's buses stop
    // at 2:07. On Monday nobody runs from 2:07 to 4:00: Sunday's night fails at every grade, the weekday's passes.
    const allNight = [...every(hm(6, 0), hm(23, 0), 30), ...every(hm(23, 7), hm(29, 7), 30), ...every(hm(4, 0), hm(5, 57), 30)];
    expect([30, 60, 90].map(g => pass(every(hm(7, 0), hm(26, 7), 30), [{ times: allNight }], g))).toEqual([false, false, false]);
    expect(pass(allNight, ['own', { times: allNight }], 30)).toBe(true);
    // Legitimate: a Sunday running on every 30 to 4:07 meets the morning-day trips; at 60 one ending 3:07 leaves 53 minutes.
    expect(pass(every(hm(7, 0), hm(28, 7), 30), [{ times: allNight }], 30)).toBe(true);
    expect([30, 60].map(g => pass(every(hm(7, 0), hm(27, 7), 30), [{ times: allNight }], g))).toEqual([false, true]);
    // CIV-1348's empty day: a next morning with no departures at the stop (no Saturday service) leaves the evening's
    // night on its own, so the wait after its last bus counts. Evening trips to 2:37 written past 24:00 and nothing
    // after: Friday's night fails at every grade, though Monday to Thursday's pass at 60.
    const from330 = [...every(hm(6, 0), hm(23, 0), 30), ...every(hm(23, 7), hm(26, 37), 30), ...every(hm(3, 30), hm(5, 30), 30)];
    expect(pass(from330, ['own'], 60)).toBe(true);
    expect([30, 60, 90].map(g => pass(from330, ['own', { times: [] }], g))).toEqual([false, false, false]);
    // Written on the morning's day only, an evening to 23:37 has no night bus of its own: that night has none in the
    // window, and with service on the other nights the day does not pass.
    const plainFrom330 = [...every(hm(6, 0), hm(23, 0), 30), ...every(hm(23, 7), hm(23, 37), 30), ...every(hm(3, 30), hm(5, 30), 30)];
    expect([60, 90].map(g => pass(plainFrom330, ['own', { times: [] }], g))).toEqual([false, false]);
    // A day with no night bus on any of its nights has no night service at all (null), as before.
    expect(pass(every(hm(6, 0), hm(23, 0), 30), ['own', { times: [] }], 60)).toBeNull();
    // Legitimate: a first morning-day bus by 3:00 with Saturday the same passes at 60.
    const from300 = [...every(hm(6, 0), hm(23, 0), 30), ...every(hm(23, 7), hm(26, 37), 30), ...every(hm(3, 0), hm(5, 30), 30)];
    expect(pass(from300, ['own', { times: from300 }], 60)).toBe(true);
  });
  it('CIV-1384: a night written on the next morning\'s day hands over to that morning\'s day service', () => {
    // A night-only route on Sunday's evening, its trips written on Monday's (a Weekday's) day, last bus 3:57: the
    // Weekday morning's daytime buses decide, never the Sunday handover.
    const night = every(hm(2, 17), hm(3, 57), 20);
    const sundayHandover: NightHandover = () => false;
    const weekdayHandover: NightHandover = (last, onMorningDay) => onMorningDay && last === hm(27, 57);
    expect(nightServicePasses([], [], 90, sundayHandover, [{ times: night, handover: weekdayHandover }])).toBe(true);
    expect(nightServicePasses([], [], 90, sundayHandover, [{ times: night }])).toBe(false);
  });
  it('CIV-1331 final review: every night-only stretch goes through the same rules', () => {
    const only = (night: number[]) => [night, nightServiceDepartureTimes(night)] as const;
    const takeover = (at: number) => (last: number) => at > last && at <= last + 90;
    // Runs only before 3:30 (1:00 to 3:20): its last bus needs a daytime handover.
    const early = only(every(hm(25, 0), hm(27, 20), 20));
    expect(nightServicePasses(...early, 90)).toBe(false);
    expect(nightServicePasses(...early, 90, takeover(hm(28, 30)))).toBe(true);
    // Runs only after 3:30 (3:40 to 5:30): early-morning service, not night service.
    const morning = only(every(hm(27, 40), hm(29, 30), 20));
    expect(nightServicePasses(...morning, 90, () => true)).toBe(false);
    // Last bus at 4:10: within the hour before 5:00 (CIV-1198), so no handover is needed.
    const tenPast = only(every(hm(26, 10), hm(28, 10), 20));
    expect(nightServicePasses(...tenPast, 90)).toBe(true);
  });
  it('CIV-1329: the 90 grade loosens the gaps between buses, never the edges', () => {
    const day = (night: number[], eveningEnd = hm(22, 0)) => ({ ...stretch(night), times: [...night, ...every(hm(6, 0), eveningEnd, 30)] }) as Stretch;
    // An owl every 75 after evening service to 1:00 passes at 90 only.
    expect([60, 90].map(g => stretchNight(day(every(hm(26, 10), hm(29, 0), 75), hm(25, 0)), g))).toEqual([false, true]);
    // RTD 45 Montbello: last bus 0:34, then 3:05, 4:05 and every 30: day service after a 2.5-hour hole fails at 90 too.
    expect(stretchNight(day([hm(24, 34), hm(27, 5), ...every(hm(28, 5), hm(30, 35), 30)]), 90)).toBe(false);
    // Day service from 3:30 does not cross the window's midpoint early enough and fails at 90.
    expect(stretchNight(day(every(hm(27, 30), hm(30, 0), 20)), 90)).toBe(false);
  });
});

describe('Overnight reads the night verdict (#1267, Ryan 2026-10-31)', () => {
  const hm = (h: number, m: number) => h * 60 + m;
  const every = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  const dir = (nightTimes: number[]) => ({ main: { kind: 'main', stops: ['a'], refStop: 'a', lengthKm: 6, times: nightTimes, nightTimes, tripCount: nightTimes.length }, tails: [] }) as unknown as DirectionStretches;
  it('TTC 301 Weekday: Overnight reads 30 or better, as Night Service 30 does (not the 71 across the 5-6am lull)', async () => {
    const r = await run('ttc-301-weekday-night');
    const p = row(r, '301', 'Weekday');
    expect(p.stretchNight30).toBe(true);
    expect((p.routeFilterHeadwayByPeriod as Record<string, number | null>).overnight).toBeLessThanOrEqual(30);
  });
  it('the value passes 30 and 60 exactly when the verdict does', () => {
    const cases = [
      every(hm(26, 0), hm(29, 0), 30),
      [...every(hm(26, 9), hm(27, 39), 30), hm(28, 17), hm(28, 47)],
      every(hm(26, 10), hm(29, 0), 45),
      every(hm(26, 0), hm(29, 0), 75),
      every(hm(26, 39), hm(29, 24), 15),
    ];
    for (const t of cases) {
      const d = dir(t);
      const v = directionNightValue(d);
      for (const gap of [30, 60]) expect(v != null && v <= gap, `${t} @${gap}`).toBe(directionNightVerdict(d, gap) !== 'fail');
    }
  });
  it('CIV-1329 (Ryan, 2026-11-04: "i only meant to include 90 mins in" the Night Service page): night service every 75 passes the 90 grade but has no Overnight value', () => {
    expect(directionNightValue(dir(every(hm(26, 0), hm(29, 0), 75)))).toBeNull();
    expect(directionNightVerdict(dir(every(hm(26, 0), hm(29, 0), 75)), 90)).toBe('pass');
    expect(directionNightVerdict(dir(every(hm(26, 0), hm(29, 0), 75)), 60)).toBe('fail');
    expect(directionNightValue(dir(every(hm(26, 0), hm(29, 0), 60)))).toBe(60);
    expect(directionNightValue(dir([hm(26, 0), hm(27, 40), hm(29, 0)]))).toBeNull();
  });
  it('Overnight is one number: no branch range and no 2-6 AM wording inputs (TTC 300, its branches every 8-15)', async () => {
    const r = await run('ttc-300-weekday-night');
    const rows = r.rows.filter(p => p.stretchPeriodRange !== undefined);
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows as Record<string, any>[]) {
      expect(p.stretchPeriodRange.overnight).toBeNull();
      expect(p.stretchPeriodTypical.overnight).toBeNull();
      expect(p.stretchPeriodOneGap.overnight).toBe(false);
      expect(p.stretchPeriodEdge?.overnight).toBeUndefined();
      expect(p.stretchPeriodGap?.overnight).toBeUndefined();
    }
  });
  it('NYC subway 3 to New Lots Av runs at night only on its night path: the route has an Overnight value, the direction none', async () => {
    const r = await run('nyct-subway-night-weekday', 'nyct');
    const rows = (r.rows as Record<string, any>[]).filter(p => p.routeShortName === '3' && p.day === 'Weekday' && p.headsign === 'New Lots Av' && p.directionFilterHeadwayByPeriod);
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows) {
      expect(p.routeFilterHeadwayByPeriod.overnight).toEqual(expect.any(Number));
      expect(p.directionFilterHeadwayByPeriod.overnight).toBeNull();
    }
  }, 30_000);
  it('day service that only starts after 3:30 has no Overnight value (TTC 102)', () => {
    expect(directionNightValue(dir(every(hm(28, 48), hm(30, 0), 12)))).toBeNull();
  });
});

describe('NYC subway S is three shuttles (#1289)', () => {
  it('each shuttle is its own route: the 42 St shuttle stops overnight, Franklin and Rockaway run all night', async () => {
    const r = await run('nyct-subway-s-weekday', 'nyct');
    expect(r.rows.some(p => p.routeShortName === 'S')).toBe(false);
    for (const name of ['42 St Shuttle', 'Franklin Shuttle', 'Rockaway Shuttle']) expect(r.stretches.get(`${name}::0::Weekday`)!.disconnected).toBeFalsy();
    expect(row(r, '42 St Shuttle', 'Weekday').stretchNight60).toBe(false);
    for (const name of ['Franklin Shuttle', 'Rockaway Shuttle']) expect(row(r, name, 'Weekday').stretchNight60).toBe(true);
  });
});

describe('night service on part of the route counts, on the part it runs (Ryan, 2026-10-15)', () => {
  it('CTA 87: the owl covers part of the route; it qualifies at 60 as part of the route, and fails 30', async () => {
    // The daytime main stretch's middle stop opens at 4:10 (no night service there), so the night
    // version decides. Oracle at its middle stops, 2-5: 14540 (dir 0) 9 departures, max gap 30;
    // 14778 (dir 1) 8 departures, max gap 31.
    const r = await run('cta-87-weekday');
    expect(r.stretches.get('87::0::Weekday')!.main!.stops.length).toBeGreaterThan(13);
    const rows = r.rows.filter(p => p.routeShortName === '87' && p.day === 'Weekday');
    expect(rows.every(p => p.stretchNight60 === true && p.stretchNightPartial60 === true)).toBe(true);
    expect(rows.every(p => p.stretchNight30 === false)).toBe(true);
    const lit = rows.filter(p => p.nightService60);
    expect(lit.length).toBeGreaterThan(0);
    // CIV-7356: every lit row says so, and each direction has a row the owl's part is drawn on.
    expect(lit.every(p => p.nightServicePartOfRoute === true)).toBe(true);
    for (const dir of new Set(lit.map(p => p.directionId))) expect(lit.some(p => p.directionId === dir && p.nightServiceStops[60].length >= 2)).toBe(true);
  });
  it('NYC subway 3, 5, M, N and R run a shorter night route: each qualifies at 30 and 60 as part of the route', async () => {
    // Oracle at each night middle stop, 2-5: every 20 (227S/226N, 504S/503N, M06S/M08N, R27S, R35S/R35N).
    const r = await run('nyct-subway-night-weekday', 'nyct');
    for (const route of ['3', '5', 'M', 'N', 'R']) {
      const rows = r.rows.filter(p => p.routeShortName === route && p.day === 'Weekday');
      expect(rows.every(p => p.stretchNight30 === true && p.stretchNight60 === true), route).toBe(true);
      expect(rows.some(p => p.nightServicePartOfRoute === true), route).toBe(true);
    }
  }, 30_000);
});

describe('CIV-7356: only the part the night buses serve is drawn and marked', () => {
  const lit = (r: Run, route: string) => r.rows.filter(p => p.routeShortName === route && p.day === 'Weekday' && p.nightService90 === true);
  const names = async (name: string, slug: string, route: string) => { const rows = lit(await run(name, slug), route); expect(rows.length, route).toBeGreaterThan(0); return rows; };
  it.each([
    ['kingcountymetro-4-night', 'kingcountymetro', '4', ['12485', '12532']], // Judkins Park to 23rd Ave S: nothing from 0:04 to 5:23
    ['cta-79-night', 'cta', '79', []],
    ['sfmta-38-44-night', 'sfmta', '44', []],
    ['sfmta-38-44-night', 'sfmta', '38', ['3566', '5511']], // the V.A. Hospital loop: nothing from 0:25 to 6:02
  ])('%s: %s %s is marked', async (name, slug, route, noNightBus) => {
    const rows = await names(name, slug, route);
    expect(rows.every(p => p.nightServicePartOfRoute === true)).toBe(true);
    expect(rows.some(p => (p.stopOrder ?? p.nightServiceLine.stops).length - p.nightServiceStops[90].length >= 2)).toBe(true);
    for (const stop of noNightBus) expect(rows.some(p => p.nightServiceStops[90].includes(stop)), stop).toBe(false);
  });
  it.each([['ttc-353-395-weekday', 'ttc', '353']])('%s: %s %s runs all night end to end', async (name, slug, route) => {
    const rows = await names(name, slug, route);
    expect(rows.every(p => p.nightServicePartOfRoute === undefined && p.nightServiceStops === undefined)).toBe(true);
  });
});

describe('D8 midpoint shadow (YRT Viva Weekday overnight)', () => {
  it('a dead start before about 4:09 is never sustained at the midpoint; the row flag applies the midpoint test (D8)', async () => {
    const r = await run('yrt-viva-weekday', 'yrt');
    for (const route of ['blue', 'purple', 'orange', 'yellow']) {
      for (const dir of [0, 1]) {
        const p = row(r, route, 'Weekday', dir);
        expect(p.stretchPeriodSustainedMid.overnight, `${route} ${dir}`).not.toBe(true);
        expect(p.headwayByPeriodSustainedMid?.overnight, `${route} ${dir}`).not.toBe(true);
      }
    }
    expect(row(r, 'yellow', 'Weekday', 0).headwayByPeriodSustained.overnight).not.toBe(true);
    // CIV-1764: orange dir 1 runs nothing before 3:30, so its 2-6 AM trips are start-up and overnight has no flag.
    expect(row(r, 'orange', 'Weekday', 1).headwayByPeriodSustained.overnight ?? null).toBeNull();
    // D8: the row's own flag applies the midpoint test: purple dir 1's overnight starts too late. CIV-1764: it starts
    // after 3:30, so those trips are start-up and overnight has no flag at all.
    expect(row(r, 'purple', 'Weekday', 1).headwayByPeriodSustained.overnight ?? false).toBe(false);
  });
});

describe('route roll-up (rule 1)', () => {
  const dir = (value: number | null) => ({
    period: Object.fromEntries(['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'].map(k => [k, { value, coverage: value, sustained: true, sustainedMid: true, mainValue: value, filterValue: value, runs: value != null, hasService: value != null }])),
    night30: true,
    night60: true,
    nightPartial30: false,
    nightPartial60: false,
    allDay: value,
    middayWait: value,
    midday: { hasReading: true, runs: true, wait: value },
    limitedOnly: false,
    frequent: false,
    research: { daytime15: false, daytime30: false, extended15: false, extended30: false },
  }) as any;
  it('a direction with no stretch data leaves the route with no value, never the other direction alone', () => {
    const route = rollupRoute([dir(10), null]);
    expect(route.period.midday.value).toBeNull();
    expect([route.night30, route.night60]).toEqual([false, false]);
  });
  it('a direction with no value in a period leaves the route with none in that period', () => {
    expect(rollupRoute([dir(10), dir(null)]).period.midday.value).toBeNull();
    expect(rollupRoute([dir(10), dir(20)]).period.midday.value).toBe(20);
  });
  it('filter value: a direction with only stray trips nulls the route; one with no service at all is skipped (one-way peak)', () => {
    const stray = dir(10);
    stray.period.midday = { ...stray.period.midday, filterValue: null, runs: false, hasService: true };
    const none = dir(10);
    none.period.midday = { ...none.period.midday, filterValue: null, runs: false, hasService: false };
    expect(rollupRoute([dir(10), stray]).period.midday.filterValue).toBeNull();
    expect(rollupRoute([dir(10), none]).period.midday.filterValue).toBe(10);
  });
  it('all day: a limited direction (#720) leaves the route with no all-day value, never the other direction alone (#899; GO 43 read every 30)', () => {
    const limited = { ...dir(55), allDay: null, limitedOnly: true };
    expect(rollupRoute([dir(30), limited]).allDay).toBeNull();
    expect(rollupRoute([dir(30), dir(55)]).allDay).toBe(55);
  });
});

describe('night tails (D3 with the D8 midpoint)', () => {
  // A trunk every 20 all night, and a branch tail whose only window trips start its day at
  // 4:47 and 4:57 (CTA 20's downtown loop): the tail does not run at night and drops out.
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
  const tail = Array.from({ length: 6 }, (_, i) => `x${i}`);
  trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  tail.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.004, -79.4]));
  const build = (tailStarts: number[]) => {
    const out: DirectionTrip[] = [];
    // Every 20 from 01:00 to 23:00 (+24h for the night) on the trunk.
    for (let m = 60; m <= 1380 + 360; m += 20) out.push({ tripId: `a${m}`, visits: trunk.map((stopId, i) => ({ stopId, minutes: m + i })) });
    for (const m of tailStarts) out.push({ tripId: `b${m}`, visits: [...trunk, ...tail].map((stopId, i) => ({ stopId, minutes: m + i })) });
    return directionStretches('k', out, id => coords.get(id));
  };
  it('a tail that only starts its day inside the window is ignored', () => {
    // Tail trips from 4:47 every 30 through the day.
    const d = build(Array.from({ length: 40 }, (_, i) => 287 + 30 * i));
    expect(d.tails).toHaveLength(1);
    expect(rollupDirection(d)!.night60).toBe(true);
  });
  it('a tail that runs across the window midpoint must pass', () => {
    // Tail trips at 2:10 and 4:20 only: across the midpoint, a 130-minute gap.
    const d = build([1570, 1700, ...Array.from({ length: 36 }, (_, i) => 360 + 30 * i)]);
    expect(rollupDirection(d)!.night60).toBe(false);
  });
});

describe('Night flags read the stretches (step 4 switch)', () => {
  it('CTA 77 passes Night 60 on its main stretch; its westbound rows are lit though the owl runs on an undrawn pattern', async () => {
    const r = await run('cta-77-weekday');
    const rows = r.rows.filter(p => p.routeShortName === '77' && p.day === 'Weekday');
    expect(rows.every(p => p.stretchNight60 === true)).toBe(true);
    for (const dir of [0, 1]) expect(rows.some(p => p.directionId === dir && p.nightService60 === true), `dir ${dir}`).toBe(true);
    expect(rows.every(p => p.nightService === p.nightService60)).toBe(true);
  });
  it('a route that fails keeps every row dark (CTA 87 at 30)', async () => {
    const r = await run('cta-87-weekday');
    expect(r.rows.filter(p => p.routeShortName === '87' && p.day === 'Weekday').some(p => p.nightService30)).toBe(false);
  });
  it('TTC 337 rows light at 30 as well as 60, as the route does (CIV-1198)', async () => {
    const r = await run('ttc-337-373-night');
    const rows = r.rows.filter(p => p.routeShortName === '337' && p.day === 'Weekday' && p.nightService60);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(p => p.nightService30)).toBe(true);
  });
});

describe('step 5a: the frequency filter reads the stretch selector (rv_)', () => {
  const filterable = (r: Run, route: string) => {
    const features = r.rows.filter(p => p.routeShortName === route).map(p => ({ properties: JSON.parse(JSON.stringify(p)) }));
    normalizeRouteFilterFeatures(features);
    return features.map(f => f.properties);
  };
  // The public rule (rv_, the slower branch decides). CIV-1822's trunk rule (tv_) is pinned separately below.
  const passes = (r: Run, route: string, day: string, period: any, max: number, trunk = false) => routePassesHeadwayFilter(filterable(r, route), period, day, max, trunk);

  // CIV-1822: the trunk rule (tv_, beta and dev) reads each route's frequent shared middle, leaving the slower branches
  // out. Expected trunk values: LA Metro 51 AM 8, TTC 123 midday 11, TTC 507 midday 8 (rv_ 24, 23 and 25).
  it('CIV-1822 trunk rule: a route whose shared middle is frequent passes at its middle, not its slowest branch', async () => {
    const la = await run('lacmta-51-weekday');
    expect([passes(la, '51', 'Weekday', 'amPeak', 8, true), passes(la, '51', 'Weekday', 'amPeak', 5, true)]).toEqual([true, false]);
    const t123 = await run('ttc-123-weekday');
    expect([passes(t123, '123', 'Weekday', 'midday', 15, true), passes(t123, '123', 'Weekday', 'midday', 10, true)]).toEqual([true, false]);
    const t507 = await run('ttc-507-weekday');
    expect([passes(t507, '507', 'Weekday', 'midday', 10, true), passes(t507, '507', 'Weekday', 'midday', 5, true)]).toEqual([true, false]);
  });
  it('CIV-1822 trunk rule: a route with no slower branch reads the same under both rules', async () => {
    for (const [fx, route, day, period, pass, fail] of [
      ['ttc-29-weekday', '29', 'Weekday', 'midday', 8, 5],
      ['cta-36-saturday', '36', 'Saturday', 'pmPeak', 15, 10],
      ['ttc-134-weekday', '134', 'Weekday', 'midday', 15, 10],
    ] as const) {
      const r = await run(fx);
      for (const trunk of [false, true]) {
        expect([fx, trunk, passes(r, route, day, period, pass, trunk), passes(r, route, day, period, fail, trunk)]).toEqual([fx, trunk, true, false]);
      }
    }
  });

  it('LA Metro 51 Weekday AM: the slower branch (24) decides, so it fails every 20 and passes every 30 (D1)', async () => {
    const r = await run('lacmta-51-weekday');
    expect([passes(r, '51', 'Weekday', 'amPeak', 20), passes(r, '51', 'Weekday', 'amPeak', 30)]).toEqual([false, true]);
  });
  it('TTC 134 Weekday midday passes every 15 (today the 231 wait hides it, #907)', async () => {
    const r = await run('ttc-134-weekday');
    expect(passes(r, '134', 'Weekday', 'midday', 15)).toBe(true);
  });
  it('TTC 123 Weekday midday: 23 (branches), passes 30 and fails 20', async () => {
    const r = await run('ttc-123-weekday');
    expect([passes(r, '123', 'Weekday', 'midday', 20), passes(r, '123', 'Weekday', 'midday', 30)]).toEqual([false, true]);
  });
  it('TTC 507 Weekday midday: Marine Parade (25) decides, passes 30 and fails 20', async () => {
    const r = await run('ttc-507-weekday');
    expect([passes(r, '507', 'Weekday', 'midday', 20), passes(r, '507', 'Weekday', 'midday', 30)]).toEqual([false, true]);
  });
  it('CTA 36 Saturday PM: 12, passes every 15 (#602)', async () => {
    const r = await run('cta-36-saturday');
    expect(passes(r, '36', 'Saturday', 'pmPeak', 15)).toBe(true);
  });
  it('TTC 29 Weekday midday: every 8 on its main stretch, passes every 10', async () => {
    const r = await run('ttc-29-weekday');
    expect(passes(r, '29', 'Weekday', 'midday', 10)).toBe(true);
  });
  it('MBTA 436 Weekday PM: the middle-stop wait of 69 fails every 60', async () => {
    const r = await run('mbta-436-weekday');
    expect(passes(r, '436', 'Weekday', 'pmPeak', 60)).toBe(false);
  });
  it('YRT Viva overnight: stray morning runs only, so no route is drawn under All overnight', async () => {
    const r = await run('yrt-viva-weekday', 'yrt');
    for (const route of ['blue', 'purple', 'orange', 'yellow']) {
      expect(passes(r, route, 'Weekday', 'overnight', Infinity), route).toBe(false);
      expect(passes(r, route, 'Weekday', 'overnight', 60), route).toBe(false);
    }
  });
});

describe('#1322: Overnight counts only service that runs through the night, by the Night Service test', () => {
  const filterable = (r: Run, route: string) => {
    const features = r.rows.filter(p => p.routeShortName === route).map(p => ({ properties: JSON.parse(JSON.stringify(p)) }));
    normalizeRouteFilterFeatures(features);
    return features.map(f => f.properties);
  };
  const passes = (r: Run, route: string, day: string) => routePassesHeadwayFilter(filterable(r, route), 'overnight', day, Infinity);
  it.each([
    ['ttc-300-weekday-night', '300', 'Weekday'],
    ['ttc-320-weekday-night', '320', 'Weekday'],
    ['ttc-320-sunday-night', '320', 'Sunday'],
    ['cta-77-weekday', '77', 'Weekday'],
  ] as const)('%s: real night service still runs Overnight and is drawn under All', async (name, route, day) => {
    const r = await run(name);
    expect(row(r, route, day).routeRunsByPeriod.overnight).toBe(true);
    expect(passes(r, route, day)).toBe(true);
  });
  it('LA Metro 105: night service on part of the route (the Vernon owl) runs Overnight, as on the Night Service page', async () => {
    const r = await run('lacmta-105');
    expect(row(r, '105', 'Weekday').routeRunsByPeriod.overnight).toBe(true);
    expect(passes(r, '105', 'Weekday')).toBe(true);
  });
  it('TTC 353 and 395, night-only routes whose first bus reaches the middle stop after 3:00, pass Night Service and run Overnight', async () => {
    const r = await run('ttc-353-395-weekday');
    for (const route of ['353', '395']) {
      expect(row(r, route, 'Weekday').routeRunsByPeriod.overnight, route).toBe(true);
      expect(passes(r, route, 'Weekday'), route).toBe(true);
    }
  });
  it('day service whose first trips leave before 6 AM is not overnight (TTC 102 from 4:48)', async () => {
    const r = await run('ttc-102-weekday');
    expect(row(r, '102', 'Weekday').routeRunsByPeriod.overnight).toBe(false);
    expect(passes(r, '102', 'Weekday')).toBe(false);
  });
});

describe('CIV-1331: one night decider, 90-minute cutoff, real feeds', () => {
  const hm = (h: number, m: number) => h * 60 + m;
  const filterable = (r: Run, route: string) => {
    const features = r.rows.filter(p => p.routeShortName === route).map(p => ({ properties: JSON.parse(JSON.stringify(p)) }));
    normalizeRouteFilterFeatures(features);
    return features.map(f => f.properties);
  };
  const passes = (r: Run, route: string, max: number) => routePassesHeadwayFilter(filterable(r, route), 'overnight', 'Weekday', max);
  it.each(['A', '45', '15'])('RTD %s: first trips of the morning are not overnight service, at any grade (#1322)', async route => {
    const r = await run('rtd-denver-first-trips-weekday', 'rtd-denver');
    const rows = r.rows.filter(p => p.routeShortName === route && p.day === 'Weekday');
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows) expect([p.nightService30, p.nightService60, p.nightService90, p.routeRunsByPeriod?.overnight], route).toEqual([false, false, false, false]);
    expect(passes(r, route, Infinity)).toBe(false);
  });
  it('LA Metro 240 owl, gaps of 61-90 minutes: passes at 90 for the Night Service page, fails at 60, and is not Overnight service (CIV-1329)', async () => {
    const r = await run('lacmta-240-owl-weekday', 'lacmta');
    const p = row(r, '240', 'Weekday');
    expect([p.stretchNight60, p.stretchNight90]).toEqual([false, true]);
    expect(r.rows.filter(x => x.routeShortName === '240' && x.day === 'Weekday').some(x => x.nightService90 && !x.nightService60)).toBe(true);
    // Ryan, 2026-11-04: "i only meant to include 90 mins in" the Night Service page.
    expect(p.routeRunsByPeriod.overnight).toBe(false);
    expect(p.routeFilterHeadwayByPeriod.overnight).toBeNull();
    expect([passes(r, '240', Infinity), passes(r, '240', 60)]).toEqual([false, false]);
  });
  it('CIV-1332: STM 376 to Côte-Vertu ends at 3:58 at its middle stop, and no other bus stops within 400 m until after 5:28: it does not run through the night', async () => {
    const r = await run('stm-376-handover-weekday', 'stm');
    const d = r.stretches.get('376::0::Weekday')!;
    expect(d.main!.nightTimes.filter(t => t <= hm(29, 0)).at(-1)).toBe(hm(27, 58));
    expect(d.main!.handover!(hm(27, 58))).toBe(false);
    expect(directionNightVerdict(d, 90)).toBe('fail');
    expect(passes(r, '376', Infinity)).toBe(false);
  });
  it('CIV-1332: TransLink N24 to Lynn Valley (last bus 3:57 at its middle stop) passes with the North Vancouver day routes nearby, and fails alone (no bus for hours after)', async () => {
    // This one-date cut also keeps two Downtown trips (2:09 and 3:12) that never cross 3:30, so the route as a whole
    // fails here on that direction; the Lynn Valley direction is the one the handover decides.
    const withDay = await run('translink-n24-handover-weekday', 'translink');
    const alone = await run('translink-n24-alone-weekday', 'translink');
    const lynnValley = (r: Run) => r.stretches.get('N24::0::Weekday')!;
    expect(lynnValley(withDay).main!.nightTimes.filter(t => t <= hm(29, 0)).at(-1)).toBe(hm(27, 57));
    expect([directionNightVerdict(lynnValley(withDay), 90), directionNightVerdict(lynnValley(alone), 90)]).toEqual(['pass', 'fail']);
  });
  it('CIV-1331 review, Friday night: a Weekday night must be taken over on the Saturday morning too (the stricter of the two mornings)', async () => {
    // The same weekday service with no Saturday service in the feed: Monday to Thursday nights are covered, Friday's is
    // not known to be, so the Weekday night does not pass.
    const noSaturday = await run('translink-n24-handover-no-saturday', 'translink');
    expect(directionNightVerdict(noSaturday.stretches.get('N24::0::Weekday')!, 90)).toBe('fail');
  });
  it('CIV-1331 review: only daytime service takes over: N24 with the other night routes nearby (N8, N19, N20, N35) and no day routes does not pass', async () => {
    const r = await run('translink-n24-night-routes-weekday', 'translink');
    expect(directionNightVerdict(r.stretches.get('N24::0::Weekday')!, 90)).toBe('fail');
  });
  it('CIV-1331 review: Saturday night hands over to Sunday morning (SamTrans 397, Saturday)', async () => {
    const withSunday = await run('samtrans-397-saturday-night', 'samtrans');
    const saturdayOnly = await run('samtrans-397-saturday-only', 'samtrans');
    const sat = (r: Run) => r.stretches.get('397::0::Saturday')!;
    expect(directionNightVerdict(sat(withSunday), 90)).toBe('pass');
    // The same Saturday with no Sunday service in the feed: Saturday's own early buses (the night before) never count.
    expect(directionNightVerdict(sat(saturdayOnly), 90)).toBe('fail');
    const rows = withSunday.rows.filter(p => p.routeShortName === '397' && p.day === 'Saturday');
    expect(rows.some(p => p.nightService90)).toBe(true);
    expect(rows[0].routeRunsByPeriod.overnight).toBe(true);
  });
  it('CIV-1331 review: Sunday night hands over to Monday (Weekday) morning (SamTrans 397, Sunday: last bus 3:37 at the middle stop)', async () => {
    const r = await run('samtrans-397-sunday-night', 'samtrans');
    const sun = r.stretches.get('397::0::Sunday')!;
    expect(sun.main!.nightTimes.filter(t => t <= hm(29, 0)).at(-1)).toBe(hm(27, 37));
    expect(directionNightVerdict(sun, 90)).toBe('pass');
    expect(r.rows.filter(p => p.routeShortName === '397' && p.day === 'Sunday').some(p => p.nightService90)).toBe(true);
  });
  it.each(['Saturday', 'Sunday'])('RTD A, 45 and 15 on %s: first trips of the morning are not overnight service', async day => {
    const r = await run('rtd-denver-first-trips-weekend', 'rtd-denver');
    for (const route of ['A', '45', '15']) {
      const rows = r.rows.filter(p => p.routeShortName === route && p.day === day);
      expect(rows.length, `${route} ${day}`).toBeGreaterThan(0);
      for (const p of rows) expect([p.nightService30, p.nightService60, p.nightService90], `${route} ${day}`).toEqual([false, false, false]);
      expect(routePassesHeadwayFilter(filterable(r, route), 'overnight', day, Infinity), `${route} ${day}`).toBe(false);
    }
  });
  it.each(['Saturday', 'Sunday'])('LA Metro 240 owl on %s: fails at 60, passes at 90, not Overnight service (CIV-1329)', async day => {
    const r = await run('lacmta-240-owl-weekend', 'lacmta');
    // CIV-1384: Sunday's night runs into Monday's (a Weekday's) morning. Toward Sherman Oaks (1) its last owl, 3:32,
    // meets the weekday's 4:32 bus 60 minutes later, where Sunday's own morning bus (the Saturday night's) is 4:33, 61
    // minutes; the other direction still fails at 60, so the route does.
    const expected = (dir: number) => (day === 'Sunday' && dir === 1 ? ['pass', 'pass'] : ['fail', 'pass']);
    for (const dir of [0, 1]) {
      const d = r.stretches.get(`240::${dir}::${day}`)!;
      expect([directionNightVerdict(d, 60), directionNightVerdict(d, 90)], `${dir}`).toEqual(expected(dir));
    }
    expect(routePassesHeadwayFilter(filterable(r, '240'), 'overnight', day, Infinity)).toBe(false);
  });
  it('rows without stretch data and stretch rows agree: both read nightServicePasses', () => {
    const every = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
    const day = every(hm(6, 0), hm(23, 0), 20);
    const cases: number[][] = [
      [...day, ...every(hm(0, 0), hm(4, 59), 30)], // all-night every 30, plain times
      [...day, hm(0, 34), hm(3, 5), ...every(hm(4, 5), hm(6, 0), 30)], // RTD 45: a hole, then the first trips
      [...day, ...every(hm(26, 10), hm(29, 0), 75)], // an owl every 75
      every(hm(27, 3), hm(29, 23), 20), // night-only, first bus at 3:03 (TTC 339)
      every(hm(26, 30), hm(27, 45), 15), // night-only, stops at 3:45
      [...day, ...every(hm(27, 30), hm(30, 0), 20)], // day service from 3:30
    ];
    for (const times of cases) for (const gap of [30, 60, 90]) {
      const nightTimes = nightServiceDepartureTimes(times);
      const stretch = { kind: 'main', stops: ['a'], refStop: 'a', lengthKm: 1, times, nightTimes, tripCount: times.length } as Stretch;
      expect(hasNightServiceAtShapeEndpoints(['a'], new Map([['a', times]]), new Map(), gap), `${times.slice(-3)} @${gap}`).toBe(stretchNight(stretch, gap) === true);
    }
  });
});

describe('step 6 shadow: headline, midday wait and Frequent Service on the stretches', () => {
  it.each([
    // [fixture, route, day, all-day headline, Frequent Service]
    ['ttc-94-weekday', '94', 'Weekday', 20, false], // the Harbord tail every 20 decides (D1)
    ['ttc-29-weekday', '29', 'Weekday', 8, true], // one main stretch every 8 (today 16 per origin)
    ['cta-j14-saturday', 'J14', 'Saturday', 10, false],
    ['ttc-507-weekday', '507', 'Weekday', 19, false], // the Marine Parade tail decides (D1): every 19 over 7-22 (25 at midday)
    ['ttc-505-weekday', '505', 'Weekday', 6, true],
  ] as const)('%s: all-day %s', async (name, route, day, allDay, frequent) => {
    const r = await run(name);
    const p = row(r, route, day);
    expect(p.stretchAllDayHeadway).toBe(allDay);
    expect(p.stretchFrequentService).toBe(day === 'Weekday' ? frequent : false);
  });
});

describe('runs through the period: the settled checks catch a straggler before the next service', () => {
  it.each([['ttc-900-weekday', '900'], ['ttc-102-weekday', '102']])('%s overnight is not drawn under All and has no value', async (name, route) => {
    // TTC 900: 26:11-26:41, then nothing until 29:19 (typical 15). TTC 102: 26:02-26:16 then 29:10
    // (typical 12), and 26:43 then 29:13 the other way.
    const r = await run(name);
    const p = row(r, route, 'Weekday');
    expect(p.routeRunsByPeriod.overnight).toBe(false);
    expect(p.routeFilterHeadwayByPeriod.overnight).toBeNull();
  });
});

describe('review fixes: partial night only where night service misses the main stretch; holes are internal gaps', () => {
  it('#1322: TTC 353 and 395 run only at night, so the 66-67 minutes before their first bus reaches the middle stop is the start of service, not a gap: they pass Night', async () => {
    const r = await run('ttc-353-395-weekday');
    for (const route of ['353', '395']) {
      const p = row(r, route, 'Weekday');
      expect([p.stretchNight60, p.stretchNightPartial60], route).toEqual([true, false]);
      expect(p.routeFilterHeadwayByPeriod.overnight, route).not.toBeNull();
    }
  });
  it('LA Metro 105: the Vernon owl stays a real part-of-route night service', async () => {
    const r = await run('lacmta-105');
    const p = row(r, '105', 'Weekday');
    expect([p.stretchNight60, p.stretchNightPartial60]).toEqual([true, true]);
  });
  it('CTA 134 and 143 PM: one-way peak service that starts at 16:14 still runs in the PM (drawn under All), read on its full-window wait', async () => {
    const r = await run('cta-134-143-weekday');
    for (const route of ['134', '143']) {
      const p = row(r, route, 'Weekday');
      expect(p.routeRunsByPeriod.pmPeak, route).toBe(true);
      expect(p.routeFilterHeadwayByPeriod.pmPeak, route).not.toBeNull();
    }
  });
});

describe('step 6: the all-day filter, the midday cap and Frequent Service read the stretches', () => {
  const filterable = (r: Run, route: string) => {
    const features = r.rows.filter(p => p.routeShortName === route).map(p => ({ properties: JSON.parse(JSON.stringify(p)) }));
    normalizeRouteFilterFeatures(features);
    return features.map(f => f.properties);
  };
  it.each([
    // [fixture, route, day, passes, fails, Frequent Service on some row]
    ['ttc-94-weekday', '94', 'Weekday', 20, 15, false],
    ['ttc-29-weekday', '29', 'Weekday', 10, 5, true],
    ['ttc-507-weekday', '507', 'Weekday', 20, 15, false],
    ['ttc-505-weekday', '505', 'Weekday', 10, 5, true],
    ['cta-j14-saturday', 'J14', 'Saturday', 10, 5, false],
    ['ttc-134-weekday', '134', 'Weekday', 15, 10, false],
    // The 8-stop Beverly tail runs only at the peaks (a 313-minute midday hole): limited, so it takes
    // no part; the route is every 10 all day and Frequent Service.
    ['cta-9-weekday', '9', 'Weekday', 10, 5, true],
  ] as const)('%s all day passes %s, fails %s', async (name, route, day, pass, fail, frequent) => {
    const r = await run(name);
    const rows = filterable(r, route);
    expect(routePassesHeadwayFilter(rows, 'all', day, pass)).toBe(true);
    expect(routePassesHeadwayFilter(rows, 'all', day, fail)).toBe(false);
    expect(rows.filter(p => p.day === day).some(p => p.frequentService === true)).toBe(frequent);
  });
  it('card rows: 505 names one row per direction (its Broadview Ave short turns are variants); 507 has a Long Branch and a Marine Parade tail', async () => {
    const r505 = await run('ttc-505-weekday');
    const roles505 = r505.rows.filter(p => p.day === 'Weekday').map(p => [p.directionId, p.headsign, p.stretchRole]);
    expect(roles505.filter(([, h]) => h === 'Broadview Ave').every(([, , role]) => role === 'variant')).toBe(true);
    const r507 = await run('ttc-507-weekday');
    const tails = r507.rows.filter(p => p.day === 'Weekday' && p.directionId === 1 && p.stretchRole === 'tail').map(p => p.headsign).sort();
    expect(tails).toEqual(['Long Branch', 'Marine Parade']);
  });
  it('#1276: stretchCovers lists every stretch a row covers, its own stretch among them; a variant covers none of its own', async () => {
    const r = await run('ttc-507-weekday');
    const rows = r.rows.filter(p => p.day === 'Weekday') as Record<string, any>[];
    for (const p of rows) {
      if (p.stretchRole === 'tail') expect(p.stretchCovers).toContain(p.stretchIndex);
      if (p.stretchRole === 'main') expect(p.stretchCovers).toContain('main');
      if (p.stretchRole === 'variant') expect(p.stretchCovers ?? []).not.toContain('main');
    }
    // A tail row also runs the shared trunk, so it covers the main stretch too.
    expect(rows.some(p => p.stretchRole === 'tail' && p.stretchCovers.includes('main'))).toBe(true);
  });
});

describe('step 6: a night route keeps an all-day value (phase 2 overnight fallback)', () => {
  it('TTC 320 Weekday night reads its overnight cadence all day, as its headline does', async () => {
    const r = await run('ttc-320-weekday-night');
    expect(row(r, '320', 'Weekday').routeAllDayHeadway).toBeLessThan(60);
  });
});

describe('step 6: a time-limited or rush-hour-only route has no all-day value (#720 classes)', () => {
  it('OC Transpo 226 (11 peak trips) reads no all-day value instead of every 18', async () => {
    const r = await run('octranspo-226-weekday');
    const rows = r.rows.filter(p => p.routeShortName === '226' && p.day === 'Weekday');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(p => p.routeAllDayHeadway === 999999)).toBe(true);
    expect(routePassesHeadwayFilter(rows, 'all', 'Weekday', 60)).toBe(false);
    // Its peak service still reads, at 60. CIV-238 (Ryan, 2026-11-19): its last bus leaves at 18:03, so the 57 minutes to
    // 7 PM count as a wait (a true end of service keeps only 10 minutes over the grade), and it no longer passes every 30.
    expect(routePassesHeadwayFilter(rows, 'pmPeak', 'Weekday', 60)).toBe(true);
    expect(routePassesHeadwayFilter(rows, 'pmPeak', 'Weekday', 30)).toBe(false);
  });
});

describe('step 6 review: all-day value and limited service from the stretch, not phase 2 per-shape classes', () => {
  const routeRows = (r: Run, route: string) => r_(r, route, 'Weekday');
  const r_ = (r: Run, route: string, day: string) => {
    const rows = r.rows.filter(p => p.routeShortName === route && p.day === day);
    expect(rows.length).toBeGreaterThan(0);
    // A fixture cut to one weekday is partial-weekday and silently keeps today's fields.
    expect(rows.every(p => p.routeFilterHeadwayByPeriod !== undefined)).toBe(true);
    return rows;
  };
  it('CapMetro 7 (every 16, 7:00-22:00 both ways, a shape per trip) keeps its all-day value and is not limited', async () => {
    const rows = routeRows(await run('capmetro-7-weekday'), '7');
    expect(rows[0].routeAllDayHeadway).toBe(17);
    expect(routePassesHeadwayFilter(rows, 'all', 'Weekday', 30)).toBe(true);
    expect(rows.some(p => isLimitedService(p))).toBe(false);
  });
  it('CTA 108 and X9 (rush hour only, a 4-5 hour midday gap both ways) have no all-day value and are limited', async () => {
    const r = await run('cta-108-x9-weekday', 'cta');
    for (const route of ['108', 'X9']) {
      const rows = routeRows(r, route);
      expect(rows[0].routeAllDayHeadway).toBe(999999);
      expect(routePassesHeadwayFilter(rows, 'all', 'Weekday', 60)).toBe(false);
      expect(rows.every(p => isLimitedService(p))).toBe(true);
    }
  });
  it('TTC 119 (every 30 at midday both ways on the shared stretch, alternating branches) reads its midday and passes all day', async () => {
    const rows = routeRows(await run('ttc-119-133-336-weekday', 'ttc'), '119');
    expect(rows[0].routeFilterHeadwayByPeriod.midday).toBe(30);
    expect(rows[0].routeMiddayCap).toBe(0);
    expect(routePassesHeadwayFilter(rows, 'all', 'Weekday', 30)).toBe(true);
    expect(rows.some(p => isLimitedService(p))).toBe(false);
  });
  it('TTC 133 is Frequent Service on the published feed: every main stretch and tail runs at least every 14, 7:00-19:00', async () => {
    // Cut from the R2 archive the reprocess reads (ttc 20261031-79294c53): southbound the main stretch
    // is read at Neilson and Ellesmere (1379), its Centenary pattern has no Centenary Hospital Loop.
    const rows = routeRows(await run('ttc-133-weekday-r2', 'ttc'), '133');
    expect(rows[0].stretchFrequentService).toBe(true);
    expect(rows.some(p => p.frequentService)).toBe(true);
  });
  it('night routes keep an all-day value by phase 2\'s overnight fallback, the slower branch deciding (TTC 300, 336, 337)', async () => {
    const r = await run('ttc-119-133-336-weekday', 'ttc');
    expect(routeRows(r, '336')[0].routeAllDayHeadway).toBe(20);
    expect(routeRows(r, '337')[0].routeAllDayHeadway).toBe(30);
    // Bloor trunk every 8 at night; its branches every 15 and 16.
    expect(routeRows(await run('ttc-300-weekday-night', 'ttc'), '300')[0].routeAllDayHeadway).toBe(15);
  });
  it('TTC 134 (every 15 at midday) is not limited service, though some of its patterns read time-limited', async () => {
    const rows = routeRows(await run('ttc-134-weekday', 'ttc'), '134');
    expect(rows[0].routeFilterHeadwayByPeriod.midday).toBe(15);
    expect(rows.some(p => p.serviceClass === 'time-limited')).toBe(true);
    expect(rows.some(p => isLimitedService(p))).toBe(false);
  });
  // Branches that are not phase 2 regular now count (D1). Oracle at each tail's middle stop.
  it('TTC 76: the 76B branch, northbound every 20-36 from 7:00 to 21:46, decides all day (25) and fails Frequent Service', async () => {
    const rows = routeRows(await run('ttc-76-weekday', 'ttc'), '76');
    expect(rows[0].routeAllDayHeadway).toBe(25);
    expect(rows.some(p => p.frequentService)).toBe(false);
  });
  it('SEPTA T3 Saturday: the 12-trip Darby branch, spread over about 12 hours, decides all day', async () => {
    const rows = r_(await run('septa-t3-saturday', 'septa'), 'T3', 'Saturday');
    expect(rows[0].routeAllDayHeadway).toBe(91);
  });
  it('MiWay 45: the 45-only stretch to Meadowvale runs every 30 and decides; the peak-only 45A Hadwen tail (311-min midday gap) does not', async () => {
    const rows = routeRows(await run('miway-45-weekday', 'miway'), '45');
    expect(rows[0].routeAllDayHeadway).toBe(32);
  });
  it('SEPTA 113 and 44: branches every 60 (113 to Chester and Claymont) and every 45 (44 by Montgomery Av) decide', async () => {
    const r = await run('septa-113-44-weekday', 'septa');
    expect(routeRows(r, '113')[0].routeAllDayHeadway).toBe(60);
    expect(routeRows(r, '44')[0].routeAllDayHeadway).toBe(42);
  });
  it('TransLink 321: every 10 all day, but not Frequent Service: its White Rock end starts 7:20 and has a 16-minute gap', async () => {
    const rows = routeRows(await run('translink-321-weekday', 'translink'), '321');
    expect(rows[0].routeAllDayHeadway).toBe(10);
    expect(rows.some(p => p.frequentService)).toBe(false);
  });
  it('GO 88 Saturday (every 90-120 at midday both ways) is not limited: the 3-trip 88C spread over the day is a schedule and shapes the main stretch', async () => {
    const rows = r_(await run('go-88-saturday', 'go'), '88', 'Saturday');
    expect(rows.some(p => p.routeHasLimitedDirection === true)).toBe(false);
    expect(rows[0].routeAllDayHeadway).toBeLessThan(999999);
  });
  it('TransLink 748 Weekday and 749 Saturday (about every 2 h, three midday trips each way) both keep an all-day value', async () => {
    const weekday = routeRows(await run('translink-748-weekday', 'translink'), '748');
    expect(weekday.some(p => p.routeHasLimitedDirection === true)).toBe(false);
    expect(weekday[0].routeAllDayHeadway).toBeLessThan(999999);
    const saturday = r_(await run('translink-749-saturday', 'translink'), '749', 'Saturday');
    expect(saturday.some(p => p.routeHasLimitedDirection === true)).toBe(false);
    expect(saturday[0].routeAllDayHeadway).toBeLessThan(999999);
  });
});

describe('a sparse overnight window gives the direction no value (#961)', () => {
  // A trunk every 20 by day; overnight (26:00-30:00) only the trips listed. #897 withholds a window
  // of exactly three departures around a hole of hours at the row, so the direction value read by
  // the card's fallback must not print its full-window wait either (MBTA 23 Sunday: every 196).
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
  trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  const build = (night: number[]) => {
    const out: DirectionTrip[] = [];
    for (let m = 360; m <= 1380; m += 20) out.push({ tripId: `a${m}`, visits: trunk.map((stopId, i) => ({ stopId, minutes: m + i })) });
    for (const m of night) out.push({ tripId: `n${m}`, visits: trunk.map((stopId, i) => ({ stopId, minutes: m + i })) });
    return directionStretches('k', out, id => coords.get(id));
  };
  it('three overnight departures around a hole (gaps 10 and 200) have no value', () => {
    expect(rollupDirection(build([1570, 1580, 1780]))!.period.overnight.filterValue).toBeNull();
  });
  it('three steady overnight departures keep theirs', () => {
    expect(rollupDirection(build([1600, 1680, 1760]))!.period.overnight.filterValue).toBe(80);
  });
});

describe('per-stop period values read like a reference stop (CIV-321 S1)', () => {
  // A trunk every 10 by day on stops t0-t9, and a branch every 30 that continues onto x0-x5: the
  // trunk stops read every trip (both patterns), the branch stops only the branch's.
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
  const branch = Array.from({ length: 6 }, (_, i) => `x${i}`);
  trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  branch.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.01, -79.4]));
  const trips: DirectionTrip[] = [];
  for (let m = 360; m <= 1320; m += 15) trips.push({ tripId: `a${m}`, visits: trunk.map((stopId, i) => ({ stopId, minutes: m + i })) });
  for (let m = 365; m <= 1320; m += 30) trips.push({ tripId: `b${m}`, visits: [...trunk, ...branch].map((stopId, i) => ({ stopId, minutes: m + i })) });
  const d = directionStretches('k', trips, id => coords.get(id));

  it('equals the main stretch value at its reference stop, period by period', () => {
    const main = d.main!;
    const values = stopPeriodValues([main.refStop], d.throughTimesAlong!);
    const own = stretchPeriods(main);
    for (const key of ['amPeak', 'midday', 'pmPeak', 'evening'] as const) {
      expect(values[key]).toBe(String(stretchFilterValue(own[key])));
    }
  });

  it('reads a branch stop on the branch trips only, and leaves a stop with no trips empty', () => {
    const values = stopPeriodValues(['t5', 'x3', 'nowhere'], d.throughTimesAlong!);
    const [trunkMidday, branchMidday, none] = decodeStopRuns(values.midday).map(v => (v == null ? '' : String(v)));
    expect(Number(trunkMidday)).toBeLessThan(Number(branchMidday));
    expect(branchMidday).toBe('30');
    expect(none).toBe('');
  });
});

describe('stop runs encode compactly and round-trip (CIV-321 S3)', () => {
  it('encodes runs and decodes them back', () => {
    const values = [30, 30, 30, 30, null, 60, 60, 15];
    expect(encodeStopRuns(values)).toBe('30*4,,60*2,15');
    expect(decodeStopRuns(encodeStopRuns(values))).toEqual(values);
    expect(decodeStopRuns(encodeStopRuns([null, null]))).toEqual([null, null]);
    expect(decodeStopRuns(undefined)).toEqual([]);
  });
});

describe('a stretch period with under three departures reads Irregular on a card row (CIV-321 S4)', () => {
  it('flags the sparse period and keeps the filter value for the map', () => {
    const stretch = { kind: 'tail' as const, stops: ['a'], refStop: 'a', lengthKm: 1, times: [600, 783, 1000, 1030, 1060, 1090], nightTimes: [], tripCount: 6 };
    const meta = stretchMetaPeriods(stretch);
    expect(meta.noRegular).toContain('midday');
    expect(meta.period.midday).not.toBeNull();
    expect(meta.noRegular).not.toContain('pmPeak');
  });
});

describe('a stretch publishes the longest gap of the departures its value reads (CIV-1069)', () => {
  it('pairs each period value with the gap between the same departures, and none where there is no value', () => {
    // Two headsigns pooled on the main stretch: every 10 through midday (9-15), one trip 5 minutes late.
    const midday = Array.from({ length: 36 }, (_, i) => 540 + i * 10).map(t => (t === 580 ? 585 : t));
    const stretch = { kind: 'main' as const, stops: ['a'], refStop: 'a', lengthKm: 1, times: midday, nightTimes: [], tripCount: midday.length };
    const meta = stretchMetaPeriods(stretch);
    expect(meta.period.midday).toBe(10);
    expect(meta.maxGap.midday).toBe(15);
    expect(meta.period.evening).toBeNull();
    expect(meta.maxGap.evening).toBeNull();
  });
});

describe('section values count trips running through a skipped stop (CIV-321)', () => {
  // Every 15 on s0-s4, but every other trip skips s2: s2's own stopping service is every 30, while
  // the track through it carries a train every 15.
  const coords = new Map<string, [number, number]>();
  const stops = ['s0', 's1', 's2', 's3', 's4'];
  stops.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  const trips: DirectionTrip[] = [];
  for (let m = 360, n = 0; m <= 1320; m += 15, n++) trips.push({ tripId: `t${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + 2 * i })).filter(v => n % 2 === 0 || v.stopId !== 's2') });
  const d = directionStretches('k', trips, id => coords.get(id));
  it('colours the skipped stop by every train through it, while its own stopping list stays every 30', () => {
    const [, , atSkipped] = decodeStopRuns(stopPeriodValues(stops, d.throughTimesAlong!).midday);
    expect(atSkipped).toBe(15);
    const own = d.timesAtStop!('s2').times.filter(t => t >= 540 && t < 900);
    expect(own[1] - own[0]).toBe(30);
  });
});

describe('Overnight section values read each stop through the night verdict (#1094)', () => {
  // Night buses every 30 from 2:00 to 4:50, then day service from 5:50: over the 2-6am window each stop
  // waits 60+ minutes between its last night bus and its first day bus, while the night verdict passes 30.
  const coords = new Map<string, [number, number]>();
  const stops = ['s0', 's1', 's2', 's3'];
  stops.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  // CIV-1331: `dayEnd` past midnight and `dayStart` by 5:00, so the night meets the day service with real gaps, not
  // a 3-hour hole before it or an 80-minute one after.
  const build = (nightStep: number, dayEnd = 1380, dayStart = 350) => {
    const trips: DirectionTrip[] = [];
    for (const [a, b, step] of [[1560, 1730, nightStep], [dayStart, dayEnd, 15]] as const)
      for (let m = a; m <= b; m += step) trips.push({ tripId: `t${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + 3 * i })) });
    return directionStretches('k', trips, id => coords.get(id));
  };
  it('a stop on a line that passes Overnight takes the line value, not its full-window wait', () => {
    const d = build(30, 1545, 290);
    expect(directionNightValue(d, true)).toBe(30);
    expect(decodeStopRuns(stopPeriodValues(stops, d.throughTimesAlong!).overnight)).toEqual([30, 30, 30, 30]);
  });
  it('a stop the verdict does not pass keeps its full-window wait (night buses every 100, over the 60 Overnight limit)', () => {
    const d = build(100);
    expect(directionNightValue(d, true)).toBeNull();
    const values = decodeStopRuns(stopPeriodValues(stops, d.throughTimesAlong!).overnight);
    expect(values.every(v => v != null && v > 90)).toBe(true);
  });
  it('CIV-1329: night buses every 75 pass the Night Service page\'s 90 grade but have no Overnight value', () => {
    const d = build(75, 1545, 290);
    expect(directionNightVerdict(d, 90)).toBe('pass');
    expect(directionNightValue(d, true)).toBeNull();
  });
  it('Late keeps the settled rule (#524): the wait after the last bus still counts', () => {
    const d = build(30);
    expect(stopPeriodValues(stops, d.throughTimesAlong!).late).toBe(encodeStopRuns(stops.map(() => stretchFilterValue(stretchPeriods(d.main!).late))));
  });
  it('CIV-1349: a stop the verdict fails at 60 reads the night\'s own longest wait, never the smaller plain value', () => {
    // Night trips written on the morning's day, every 20 from 2:00 (or 3:10) to 4:30; day service to 1:30 and from 5:00,
    // so the night's own gaps are all 20 and the plain overnight reading is every 20.
    const plain = (nightFrom: number) => {
      const trips: DirectionTrip[] = [];
      for (const [a, b, step] of [[nightFrom, 290, 20], [300, 1530, 15]] as const)
        for (let m = a; m <= b; m += step) trips.push({ tripId: `p${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + 3 * i })) });
      return directionStretches('k', trips, id => coords.get(id));
    };
    const d = plain(120);
    // Its own evening stands in without next days: the night passes at 20 and every stop reads 20.
    expect(decodeStopRuns(stopPeriodValues(stops, d.throughTimesAlong!).overnight)).toEqual([20, 20, 20, 20]);
    // CIV-1384: Sunday's evening ends at 0:50, 70 minutes before Monday's (a Weekday's) first night bus. That is
    // Sunday's night: its verdict fails at 60 and the stop reads that wait, 70, not the plain every-20 of the night trips.
    const sunday = Array.from({ length: 30 }, (_, i) => 620 + i * 30);
    const evening = (times: number[]) => {
      const trips: DirectionTrip[] = times.map(m => ({ tripId: `s${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + 3 * i })) }));
      return directionStretches('k', trips, id => coords.get(id));
    };
    // The weekday's departures at each stop, offset along the line like the trips above.
    const weekdayAt = (stopId: string) => [...d.throughTimesAlong!([stopId])[0].times];
    const sundayNight = (times: number[]) => decodeStopRuns(stopPeriodValues(stops, evening(times).throughTimesAlong!, undefined, stopId => [{ times: weekdayAt(stopId) }]).overnight);
    expect(sundayNight(sunday)).toEqual([70, 70, 70, 70]);
    // Legitimate: a Sunday evening running to 1:30 leaves the night passing at 20.
    expect(sundayNight([...sunday, 1510, 1530])).toEqual([20, 20, 20, 20]);
    // Night trips from 3:10 and a Friday whose night has no bus at all (no Saturday morning trips): no gap ever passes
    // for the weekday, so there is no value, not 20.
    const late = plain(190);
    expect(decodeStopRuns(stopPeriodValues(stops, late.throughTimesAlong!, undefined, () => ['own', { times: [] }]).overnight)).toEqual([null, null, null, null]);
  });
});

describe('rule 3: sibling branches that take turns through a period (#1072, HSR 16 Ancaster)', () => {
  // A trunk t0-t9 and two branches off its end, w (Wilson) and f (Fiddler's Green), 6 stops and
  // about 2 km each, that end at the same terminal. HSR 16 weekday: every 30 via Wilson until about 12:10, then every 30 via
  // Fiddler's Green, so the trunk is every 30 all day and each branch alone has a 170-minute
  // midday wait.
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
  const w = Array.from({ length: 6 }, (_, i) => `w${i}`);
  const f = Array.from({ length: 6 }, (_, i) => `f${i}`);
  trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  w.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.004, -79.4]));
  f.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.004, -79.45]));
  // Both branches rejoin at one terminal, z (Garner at Wilson); g is a branch to another terminal.
  const g = Array.from({ length: 6 }, (_, i) => `g${i}`);
  g.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.004, -79.35]));
  coords.set('z', [43.73, -79.425]);
  const trip = (id: string, m: number, branch: readonly string[]): DirectionTrip => ({ tripId: id, visits: [...trunk, ...branch, ...(branch === w || branch === f ? ['z'] : [])].map((stopId, i) => ({ stopId, minutes: m + i })) });
  const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };
  const build = (wStarts: number[], other: number[], otherBranch: readonly string[]) =>
    directionStretches('r::0::Weekday', [...wStarts.map(m => trip(`w${m}`, m, w)), ...other.map(m => trip(`o${m}`, m, otherBranch))], id => coords.get(id));
  const without = (d: DirectionStretches) => rollupDirection({ ...d, tailHandoverTimes: undefined })!;

  it('regression: Wilson until 12:00, then Fiddler\'s Green every 30: midday reads 30, not the branch\'s 170-minute wait', () => {
    const d = build(every(360, 720, 30), every(750, 1380, 30), f);
    expect(d.tails).toHaveLength(2);
    // #1749: without the handover, each branch's long wait is only to the period's edge, so neither sets the value either.
    expect(without(d).period.midday.filterValue).toBe(30);
    const r = rollupDirection(d)!;
    expect(r.period.midday.filterValue).toBe(30);
    expect(r.period.midday.value).toBe(30);
    // Every other period, the all-day value and Frequent Service are unchanged.
    for (const key of ['amPeak', 'pmPeak', 'evening', 'late', 'overnight'] as const) expect(r.period[key]).toEqual(without(d).period[key]);
    expect(r.allDay).toBe(without(d).allDay);
    expect(r.frequent).toBe(without(d).frequent);
  });

  it('the slower branch still decides (D1): a trunk every 15 with branches taking turns every 30 reads 30, not the trunk\'s 15', () => {
    const wTrips = every(360, 720, 30), fTrips = every(750, 1380, 30);
    const turns = every(375, 1365, 30);
    const d = directionStretches('r::0::Weekday', [...wTrips.map(m => trip(`w${m}`, m, w)), ...fTrips.map(m => trip(`f${m}`, m, f)), ...turns.map(m => trip(`s${m}`, m, []))], id => coords.get(id));
    // #1749: without the handover, both branches stop or start partway and the trunk's 15 is left; taking turns, they read 30.
    expect(without(d).period.midday.filterValue).toBe(15);
    expect(rollupDirection(d)!.period.midday.filterValue).toBe(30);
  });

  it('#1749 (overrides CIV-1241): a branch that stops at 12:00 while only trunk trips run after it no longer sets the value', () => {
    const d = build(every(360, 720, 30), every(750, 1380, 30), []);
    expect(d.tails).toHaveLength(1);
    expect(rollupDirection(d)).toEqual(without(d));
    expect(rollupDirection(d)!.period.midday.filterValue).toBe(30);
  });

  it('CIV-1241 with #1749: a branch that runs every 30 and stops at 12:00 still reads its stop time on its row, but its wait no longer sets the value', () => {
    const d = build(every(360, 720, 30), every(750, 1380, 30), []);
    const r = rollupDirection(d)!;
    const edge = r.period.midday.edge!;
    expect(edge.every).toBe(30);
    expect(edge.from).toBeUndefined();
    expect(edge.until).toBeGreaterThanOrEqual(720);
    expect(edge.until).toBeLessThan(750);
    // #1749: the wait from the branch's last trip to the window's end no longer sets the value; the trunk's 30 does.
    expect(r.period.midday.filterValue).toBe(30);
    expect(r.period.midday.gap).toBeNull();
    // #1276: the edge names the branch that set it, the index a row standing for it carries.
    expect(d.tails).toHaveLength(1);
    expect(edge.stretch).toBe(0);
  });

  it('#1749: a branch that starts partway (trunk trips only before it) names its start on its row and leaves the value to the trunk', () => {
    const d = build(every(690, 1380, 30), every(360, 660, 30), []);
    expect(d.tails).toHaveLength(1);
    expect(stretchPeriods(d.tails[0]).midday.coverage).toBeGreaterThan(60);
    const r = rollupDirection(d)!;
    expect(r.period.midday.filterValue).toBe(30);
    expect(r.period.midday.edge).toMatchObject({ every: 30, stretch: 0 });
    expect(r.period.midday.edge!.from).toBeGreaterThanOrEqual(690);
  });

  it('#1749 legitimate: a branch that runs through the period every 90 still sets the value (its wait is between buses, not to the edge)', () => {
    const d = build(every(360, 1380, 90), every(375, 1365, 30), []);
    expect(d.tails).toHaveLength(1);
    expect(rollupDirection(d)!.period.midday.filterValue).toBeGreaterThan(60);
  });

  it('#1276: an edge read on the main stretch names the main stretch', () => {
    const coordsM = new Map<string, [number, number]>(trunk.map((id, i) => [id, [43.6 + i * 0.01, -79.4]]));
    // Every 30 from 6:00, stopping at 12:00: the main stretch's own early end sets the midday value.
    const d = directionStretches('m::0::Weekday', every(360, 720, 30).map(m => trip(`m${m}`, m, [])), id => coordsM.get(id));
    const edge = rollupDirection(d)!.period.midday.edge;
    expect(edge).toMatchObject({ every: 30, stretch: 'main' });
  });

  it('CIV-1241 legitimate: branches taking turns read their spacing, with no edge', () => {
    const r = rollupDirection(build(every(360, 720, 30), every(750, 1380, 30), f))!;
    expect(r.period.midday.filterValue).toBe(30);
    expect(r.period.midday.edge).toBeNull();
  });

  it('CIV-1241 legitimate: a branch that runs all day has no edge', () => {
    const d = build(every(360, 1380, 30), every(375, 1365, 30), []);
    expect(d.tails).toHaveLength(1);
    expect(rollupDirection(d)!.period.midday.edge).toBeNull();
  });

  it('legitimate: a few variant trips to another terminal are not a sibling branch (AC Transit 22\'s late Grand Lake runs)', () => {
    const after = every(750, 1380, 30);
    const odd = new Set([750, 780, 810]);
    const d = directionStretches('r::0::Weekday', [
      ...every(360, 720, 30).map(m => trip(`w${m}`, m, w)),
      ...after.map(m => trip(`o${m}`, m, odd.has(m) ? f : [])),
    ], id => coords.get(id));
    expect(d.tails).toHaveLength(1);
    expect(rollupDirection(d)).toEqual(without(d));
    // #1749: the Wilson branch stops at 12:00, so its wait to the edge no longer sets the value.
    expect(rollupDirection(d)!.period.midday.filterValue).toBe(30);
  });

  it('legitimate: a cut-back or extension to another terminal is not a handover (CTA 28, TransLink 9)', () => {
    const d = build(every(360, 720, 30), every(750, 1380, 30), g);
    expect(d.tails).toHaveLength(2);
    expect(rollupDirection(d)).toEqual(without(d));
    // #1749: each branch only stops or starts partway, so neither branch's wait to the edge sets the value.
    expect(rollupDirection(d)!.period.midday.filterValue).toBe(30);
  });

  it('legitimate: a sibling that overlaps the branch in time is not a handover', () => {
    const d = build(every(360, 720, 30), every(675, 1380, 30), f);
    expect(rollupDirection(d)).toEqual(without(d));
  });

  it('legitimate: a sibling at a slower cadence (every 60 after every 30) is not a handover', () => {
    const d = build(every(360, 720, 30), every(780, 1380, 60), f);
    expect(rollupDirection(d)).toEqual(without(d));
  });
});

describe('a tail that does not run through a period, by the main stretch\'s rule (#1115)', () => {
  const tail = (times: number[]) => ({ kind: 'tail' as const, stops: ['a'], refStop: 'a', lengthKm: 1, times, nightTimes: [], tripCount: times.length });
  const every = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

  it('a peak-only branch (TTC 84 to Pioneer Village: every 20 to 9:35, none until 15:12) does not run through midday', () => {
    const { notThrough } = tailNotThrough(tail([...every(375, 575, 20), ...every(912, 1110, 30)]));
    expect(notThrough).toContain('midday');
    expect(notThrough).not.toContain('amPeak');
    expect(notThrough).not.toContain('pmPeak');
  });

  it('a branch running through the period unevenly still runs through it (OC Transpo 63 PM: every 15 with one 32-minute gap)', () => {
    const pm = [929, 944, 959, 1014, 1029, 1061, 1076, 1091, 1106, 1121];
    expect(tailNotThrough(tail(pm)).notThrough).not.toContain('pmPeak');
  });

  it('a branch running every 12 all day runs through every daytime period', () => {
    const { notThrough } = tailNotThrough(tail(every(360, 1380, 12)));
    expect(notThrough.filter(p => ['amPeak', 'midday', 'pmPeak', 'evening'].includes(p))).toEqual([]);
  });
});

describe('CIV-1248: a period the route covers only part of reads its slowest stretch (D1)', () => {
  const am = (r: Run, route: string, dir: number) => r.rows.filter(p => p.routeShortName === route && p.day === 'Sunday' && p.directionId === dir) as Record<string, any>[];
  it('TTC 110 Sunday AM to Islington: the branches run every 30 from about 7:53, not the trunk\'s every 15; no filter value (D8)', async () => {
    const rows = am(await run('ttc-110-79-sunday'), '110', 1);
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows) {
      expect(p.stretchPeriodEdge.amPeak).toEqual({ from: 473, every: 30, stretch: 0 });
      expect(p.directionFilterHeadwayByPeriod.amPeak).toBeNull();
      expect(p.routeFilterHeadwayByPeriod.amPeak).toBeNull();
    }
    // A row that covers that branch carries it, so the card can place the words (#1276).
    expect(rows.some(p => p.stretchCovers?.includes(0))).toBe(true);
  });
  it('TTC 110 Sunday AM to Islington via Browns Line: the row carrying the edge is not marked as running under three trips (#1277)', async () => {
    const rows = am(await run('ttc-110-79-sunday'), '110', 1).filter(p => p.stretchCovers?.includes(p.stretchPeriodEdge.amPeak.stretch));
    expect(rows.map(p => p.headsign)).toContain('Islington via Browns Line and Horner');
    for (const p of rows) expect(p.noOwnServiceByPeriod ?? []).not.toContain('amPeak');
  });
  it('TTC 110 Sunday AM southbound: Kipling runs the whole period every 30, so the direction reads its 30 from 7:29, not the trunk\'s every 15 from 8:07', async () => {
    const all = am(await run('ttc-110-79-sunday'), '110', 0);
    const kipling = all.find(r => r.headsign === 'Kipling and Lake Shore')!;
    for (const p of all) {
      expect(p.stretchPeriodEdge.amPeak).toEqual({ from: 449, every: 30, stretch: kipling.stretchIndex });
      expect(p.directionFilterHeadwayByPeriod.amPeak).toBeNull();
    }
  });
  it('TTC 79 Sunday AM: every 30 on the slower branch (was the trunk\'s every 15)', async () => {
    const rows = am(await run('ttc-110-79-sunday'), '79', 0);
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows) {
      expect(p.stretchPeriodEdge.amPeak.every).toBe(30);
      expect(p.stretchPeriodEdge.amPeak.stretch).not.toBe('main');
      expect(p.directionFilterHeadwayByPeriod.amPeak).toBeNull();
    }
  });
  it('TTC 952 weekday midday to Pearson: only the branch runs into midday, until 9:42 every 12; no filter value (D8)', async () => {
    const rows = (await run('ttc-952-weekday')).rows.filter(p => p.routeShortName === '952' && p.day === 'Weekday' && p.directionId === 1) as Record<string, any>[];
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows) {
      expect(p.stretchPeriodEdge.midday).toEqual({ until: 582, every: 12, stretch: 0 });
      expect(p.directionFilterHeadwayByPeriod.midday).toBeNull();
      expect(p.routeFilterHeadwayByPeriod.midday).toBeNull();
    }
  });
});

describe('CIV-1251: each stretch carries its own late start or early end', () => {
  const rows = async (dir: number) => (await run('ttc-110-79-sunday')).rows.filter(p => p.routeShortName === '110' && p.day === 'Sunday' && p.directionId === dir) as Record<string, any>[];
  // CIV-6491 (Atlas-Internal#1959): each stretch publishes its first and last stop, which bound its stop count on the row's line.
  it('TTC 110 Sunday: the main stretch and each tail name their first and last stop', async () => {
    for (const p of await rows(0)) {
      const order: string[] = p.fullStopOrder ?? p.stopOrder;
      for (const s of [p.stretchMeta.main, ...p.stretchMeta.tails].filter(Boolean)) {
        expect(typeof s.first).toBe('string');
        expect(typeof s.last).toBe('string');
        if (order.includes(s.first) && order.includes(s.last)) expect(order.indexOf(s.last) - order.indexOf(s.first) + 1).toBe(s.stops);
      }
    }
  });
  it('TTC 110 Sunday AM southbound: the shared stretch every 15 from 8:07, Kipling every 30 from its first trip at 7:29', async () => {
    const [p] = await rows(0);
    expect(p.stretchMeta.main.edge.amPeak).toEqual({ from: 487, every: 15 });
    const kipling = (await rows(0)).find(r => r.headsign === 'Kipling and Lake Shore')!;
    expect(p.stretchMeta.tails[kipling.stretchIndex].edge.amPeak).toEqual({ from: 449, every: 30 });
  });
  it('legitimate: Long Branch has two trips before 9 (8:05, 8:35), under the three a reading needs, so no AM edge of its own', async () => {
    const all = await rows(0);
    const longBranch = all.find(r => r.headsign === 'Long Branch via Horner and Browns Line')!;
    expect(all[0].stretchMeta.tails[longBranch.stretchIndex].edge?.amPeak).toBeUndefined();
  });
  it('overnight never carries a stretch edge (#1267)', async () => {
    for (const p of await rows(0)) for (const st of [p.stretchMeta.main, ...p.stretchMeta.tails]) expect(st.edge?.overnight).toBeUndefined();
  });
});

describe('a stretch publishes its reference stop\'s departures per clock hour (#1343)', () => {
  it('counts every departure at refStop by hour, as the row\'s own counts are built', () => {
    // Bustang South to Colorado Springs at its mid-route reference stop: evening buses at 6:30, 7:40 and 8:45 PM.
    const stretch = { kind: 'main' as const, stops: ['a', 'b'], refStop: 'a', lengthKm: 100, times: [1110, 1180, 1245], nightTimes: [], tripCount: 3 };
    expect(stretchMetaPeriods(stretch).departuresByHour).toEqual({ 18: 1, 19: 1, 20: 1 });
  });

  it('keeps after-midnight hours as GTFS hours (25 is 1 AM)', () => {
    const stretch = { kind: 'main' as const, stops: ['a'], refStop: 'a', lengthKm: 1, times: [1430, 1450, 1510], nightTimes: [], tripCount: 3 };
    expect(stretchMetaPeriods(stretch).departuresByHour).toEqual({ 23: 1, 24: 1, 25: 1 });
  });
});

// CIV-5610: the test-only stretchDepartureSpan wrapper is gone; this pins computeDepartureSpan over SPARKLINE_HOURS, what it read.
describe('stretch departure span (CIV-1611)', () => {
  it('gives the first and last departure in whole minutes, across midnight too', async () => {
    const { computeDepartureSpan } = await import('../headway-utils');
    const { SPARKLINE_HOURS } = await import('../../shared/config');
    const stretchDepartureSpan = (times: readonly number[]) => { const span = computeDepartureSpan([...times], SPARKLINE_HOURS); return span ? { span } : {}; };
    expect(stretchDepartureSpan([436.4, 500, 1505.6])).toEqual({ span: { first: 436, last: 1506, gaps: [[500, 1506]] } });
    // 4:51 AM is before the counted hours (5 AM on), so no first time is claimed (CIV-1605).
    expect(stretchDepartureSpan([291, 330, 600])).toEqual({ span: { last: 600, gaps: [[330, 600]] } });
    expect(stretchDepartureSpan([])).toEqual({});
  });
});

describe('CIV-1579 shadow: the trunk value (the main stretch alone, every direction passing)', () => {
  // A DRT 901-shaped direction: an 18-stop trunk (about 19 km) every 10, three patterns every 30 each: the trunk
  // alone, the trunk plus branch A (6 stops, about 2 km), the trunk plus branch B. The branches set the route at 30
  // (D1); the trunk reads 10.
  const coords = new Map<string, [number, number]>();
  const stopsOf = (prefix: string, n: number, at: (i: number) => [number, number]) =>
    Array.from({ length: n }, (_, i) => { const id = `${prefix}${i}`; coords.set(id, at(i)); return id; });
  const trunk = stopsOf('t', 18, i => [43.6 + i * 0.01, -79.4]);
  const branchA = stopsOf('a', 6, i => [43.78 + (i + 1) * 0.004, -79.4]);
  const branchB = stopsOf('b', 6, i => [43.77, -79.4 + (i + 1) * 0.005]);
  const shortTrunk = stopsOf('s', 4, i => [44 + i * 0.01, -79.4]);
  const tinyTrunk = stopsOf('m', 6, i => [44.2 + i * 0.001, -79.4]);
  const trip = (id: string, start: number, stops: readonly string[]): DirectionTrip => ({ tripId: id, visits: stops.map((stopId, i) => ({ stopId, minutes: start + i })) });
  /** Trips every `every` minutes from `from` to `to`, rotating through `patterns`. */
  const build = (key: string, every: number, from: number, to: number, patterns: ReadonlyArray<readonly string[]>, extra: number[] = []) => {
    const out: DirectionTrip[] = [];
    let n = 0;
    for (let m = from; m <= to; m += every, n++) out.push(trip(`${key}-${m}`, m, patterns[n % patterns.length]));
    for (const m of extra) out.push(trip(`${key}-x${m}`, m, patterns[0]));
    return directionStretches(`${key}::Weekday`, out, id => coords.get(id));
  };
  const drt901 = (key: string) => build(key, 10, 360, 1380, [trunk, [...trunk, ...branchA], [...trunk, ...branchB]]);
  const daytime = ['amPeak', 'midday', 'pmPeak'] as const;

  it('a DRT 901-shaped direction: rv 30 from its branches, tv 10 from its trunk', () => {
    const d = drt901('901::0');
    expect(d.tails).toHaveLength(2);
    const dir = rollupDirection(d)!;
    for (const k of daytime) {
      expect(dir.period[k].filterValue).toBe(30);
      expect(dir.period[k].trunkFilterValue).toBe(10);
    }
    const route = rollupRoute([dir, rollupDirection(drt901('901::1'))]);
    for (const k of daytime) expect([route.period[k].trunkFilterValue, route.period[k].filterValue]).toEqual([10, 30]);
  });
  it('every direction must pass: one direction whose trunk reads 20 gives the route 20', () => {
    const slow = rollupDirection(build('r::1', 20, 360, 1380, [trunk]))!;
    expect(slow.period.midday.trunkFilterValue).toBe(20);
    const route = rollupRoute([rollupDirection(drt901('r::0')), slow]);
    expect(route.period.midday.trunkFilterValue).toBe(20);
    expect(route.period.midday.filterValue).toBe(30);
  });
  it('a direction with no service in the period is skipped (a one-way peak direction)', () => {
    // The other direction runs every 10 from 6:00 to 8:40 only.
    const peak = rollupDirection(build('p::1', 10, 360, 520, [trunk]))!;
    expect(peak.period.midday.hasService).toBe(false);
    const route = rollupRoute([rollupDirection(drt901('p::0')), peak]);
    expect(route.period.midday.trunkFilterValue).toBe(10);
    expect(route.period.amPeak.trunkFilterValue).toBe(10);
  });
  it('a main stretch that does not run through the period gives no value, for the direction and the route', () => {
    // Every 10 until 11:00: departures at midday only before its midpoint (12:00).
    const early = rollupDirection(build('e::1', 10, 360, 660, [trunk]))!;
    expect(early.period.midday.hasService).toBe(true);
    expect(early.period.midday.runs).toBe(false);
    expect(early.period.midday.trunkFilterValue).toBeNull();
    expect(rollupRoute([rollupDirection(drt901('e::0')), early]).period.midday.trunkFilterValue).toBeNull();
  });
  it('a trunk under 5 stops, or under 1 km, has no trunk value (the branch minimum); the D1 value is untouched', () => {
    const short = rollupDirection(build('s::0', 10, 360, 1380, [shortTrunk]))!;
    expect(short.period.midday.filterValue).toBe(10);
    expect(short.period.midday.trunkFilterValue).toBeNull();
    const tiny = build('m::0', 10, 360, 1380, [tinyTrunk]);
    expect(tiny.main!.stops).toHaveLength(6);
    expect(tiny.main!.lengthKm).toBeLessThan(1);
    expect(rollupDirection(tiny)!.period.midday.filterValue).toBe(10);
    expect(rollupDirection(tiny)!.period.midday.trunkFilterValue).toBeNull();
  });
  it('a sparse overnight window (three departures around a hole) gives no trunk value; a steady night does', () => {
    const sparse = rollupDirection(build('n::0', 20, 360, 1380, [trunk], [1570, 1580, 1780]))!;
    expect(sparse.period.overnight.trunkFilterValue).toBeNull();
    const steady = rollupDirection(build('n::1', 20, 360, 1800, [trunk]))!;
    expect(steady.period.overnight.trunkFilterValue).toBe(20);
  });

  describe('stamped on the route file, all or none per route-day', () => {
    const feature = (dirId: string, stopOrder: readonly string[]) => ({ properties: { dirId, stopOrder: [...stopOrder] } as Record<string, unknown> });
    const NEW = ['routeTrunkHeadwayByPeriod', 'trunkStopMask'];
    const stamp = (features: ReturnType<typeof feature>[], byKey: Map<string, DirectionStretches>) =>
      stampStretchShadow(features, byKey, f => ({ group: '901', dirId: f.properties.dirId as string, day: 'Weekday' }), f => f.properties.stopOrder as string[]);
    it('both directions with stretch data: every row carries the fields, rv 30 and tv 10, and the mask marks the trunk stops', () => {
      const byKey = new Map([['901::0::Weekday', drt901('901::0')], ['901::1::Weekday', drt901('901::1')]]);
      const rows = [feature('0', [...trunk, ...branchA]), feature('0', [...trunk, ...branchB]), feature('1', trunk)];
      stamp(rows, byKey);
      for (const r of rows) for (const k of NEW) expect(r.properties[k]).toBeDefined();
      expect((rows[0].properties.routeTrunkHeadwayByPeriod as any).midday).toBe(10);
      expect((rows[0].properties.routeFilterHeadwayByPeriod as any).midday).toBe(30);
      expect(rows[0].properties.trunkStopMask).toBe('1*18,*6');
      expect(decodeStopRuns(rows[0].properties.trunkStopMask as string)).toEqual([...Array(18).fill(1), ...Array(6).fill(null)]);
      expect(rows[2].properties.trunkStopMask).toBe('1*18');
      // CIV-3748: a route-day with its figure carries no reason.
      for (const r of rows) expect(r.properties.routeNoFigureReason).toBeUndefined();
    });
    it('one direction without stretch data: no row of the route-day carries them, as for routeFilterHeadwayByPeriod', () => {
      const byKey = new Map([['901::0::Weekday', drt901('901::0')]]);
      const rows = [feature('0', [...trunk, ...branchA]), feature('1', trunk)];
      stamp(rows, byKey);
      for (const r of rows) for (const k of [...NEW, 'routeFilterHeadwayByPeriod']) expect(r.properties[k]).toBeUndefined();
      // CIV-3748: every row says why: one direction has no stretch.
      for (const r of rows) expect(r.properties.routeNoFigureReason).toBe('directionWithoutStretch');
    });
    it('no direction with stretch data: every row says no stretch (CIV-3748)', () => {
      const rows = [feature('0', trunk), feature('1', trunk)];
      stamp(rows, new Map());
      for (const r of rows) expect(r.properties.routeNoFigureReason).toBe('noStretch');
    });
    it('a short trunk (under 5 stops) stamps tv = rv, so the route keeps its D1 reading; a period with no service has neither', () => {
      // Every 10 from 6:00 to 14:00 on a 4-stop line: no trunk value, rv 10 by day; no service from the PM peak on.
      const short = build('s4::0', 10, 360, 840, [shortTrunk]);
      expect(rollupDirection(short)!.period.midday.trunkFilterValue).toBeNull();
      const rows = [feature('0', shortTrunk)];
      stamp(rows, new Map([['901::0::Weekday', short]]));
      const rv = rows[0].properties.routeFilterHeadwayByPeriod as any, tv = rows[0].properties.routeTrunkHeadwayByPeriod as any;
      expect([rv.amPeak, rv.midday]).toEqual([10, 10]);
      expect([tv.amPeak, tv.midday]).toEqual([10, 10]);
      expect([rv.pmPeak, tv.pmPeak, rv.evening, tv.evening]).toEqual([null, null, null, null]);
    });
  });
});
