import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { SPEED_FILE_SUFFIX, isSpeedFileName, isWeekday, speedFileName, speedNetworkFile, speedNetworkFileName, type SpeedFile, speedStretches, speedTraversals, summarizeSpeed, summarizeStuck, tripTimeSec, type SpeedTraversal } from '../liveSpeed';
import { dropLineEnds, stuckSecIn } from '../liveStuck';
import { SPEED_MINIMUMS, STUCK_TIME } from '../rules/live';
import type { Pattern } from '../segmentDelay';

// CIV-2919: Speed, average speed by stretch and time of day, with Ryan's starting minimums (SPEED_MINIMUMS).
const shape = { pts: [[0, 0], [0, 0.03]] as [number, number][], cum: [0, 3000], total: 3000 };
const pattern: Pattern = { id: 'p', directionId: 0, shape: shape as never, stops: [0, 150, 300, 450, 900, 1000, 1600, 1700].map((along, i) => ({ stopId: `s${i}`, along })) };

describe('speedStretches (CIV-2919)', () => {
  it('merges consecutive stops until a stretch reaches the minimum length, the short end joining the last', () => {
    const s = speedStretches(pattern, 25);
    expect(s.map(x => `${x.fromStopId}-${x.toStopId}`)).toEqual(['s0-s3', 's3-s4', 's4-s7']);
    // Measured from leaving the first stop (25 m past it) to reaching the last.
    expect(s[0].metres).toBe(450 - 25);
  });
  it('a pattern shorter than the minimum has no stretch', () => {
    expect(speedStretches({ ...pattern, stops: pattern.stops.slice(0, 3) }, 25)).toEqual([]);
  });
});

describe('speedTraversals (CIV-2919)', () => {
  it('times a stretch from leaving its first stop to reaching its last, within one unbroken leg', () => {
    const stretches = speedStretches(pattern, 25);
    // 5 m/s along the line from t=0, one fix a minute.
    const projected = Array.from({ length: 8 }, (_, i) => ({ t: i * 60, along: i * 300, perpM: 5 }));
    const t = speedTraversals(projected, pattern, stretches, '2026-11-18', 25);
    expect(t[0]).toMatchObject({ key: '0|s0|s3', departT: 5, sec: 85, date: '2026-11-18' });
  });
});

describe('summarizeSpeed (CIV-2919)', () => {
  const stretch = { fromStopId: 'a', toStopId: 'b', directionId: 0, metres: 1000 };
  const key = '0|a|b';
  // Hours as epoch seconds / 3600 (UTC), for the test's own clock.
  const hourOf = (t: number) => Math.floor(t / 3600) % 24;
  const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}`; // 2026-11-16 is a Monday
  const trips = (days: number[], perDaySlot: number, hour: number, sec: number): SpeedTraversal[] =>
    days.flatMap(d => Array.from({ length: perDaySlot }, (_, i) => ({ key, departT: hour * 3600 + i * 60, sec, date: day(d) })));
  const weekdays7 = [16, 17, 18, 19, 20, 23, 24];

  it('gives average speed per slot (total distance over total time), weekdays only', () => {
    const t = [...trips(weekdays7, 3, 7, 300), ...trips(weekdays7, 3, 16, 400), ...trips([21, 22], 5, 7, 60)];
    const [s] = summarizeSpeed([stretch], t, hourOf);
    expect(s.kmh.amPeak).toBe(12);
    expect(s.kmh.pmPeak).toBe(9);
    expect(s.kmh.midday).toBeNull();
    expect(s.weekdays).toBe(7);
    expect(s.totalTrips).toBe(42);
  });

  // CIV-5053: Spokane 1's first and last stretches record no trip (dropLineEnds) and read "line end", never "too few weekdays".
  it('a line-end stretch with no recorded trip says lineEnd; a middle one with none still says weekdays', () => {
    const route = [stretch, { fromStopId: 'b', toStopId: 'c', directionId: 0, metres: 1000 }, { fromStopId: 'c', toStopId: 'd', directionId: 0, metres: 1000 }];
    const out = summarizeSpeed(route, trips(weekdays7, 6, 7, 300), hourOf);
    expect(out.map(x => x.notMeasured)).toEqual([undefined, 'weekdays', 'lineEnd']);
  });

  it('shows nothing below the weekday, trip and per-slot minimums', () => {
    const six = summarizeSpeed([stretch], trips(weekdays7.slice(0, 6), 6, 7, 300), hourOf)[0];
    expect(six).toMatchObject({ notMeasured: 'weekdays', kmh: { amPeak: null } });
    const few = summarizeSpeed([stretch], trips(weekdays7, 1, 7, 300), hourOf)[0];
    expect(few.notMeasured).toBe('trips');
    // Enough trips overall, but one slot under its own minimum.
    const t = [...trips(weekdays7, 4, 7, 300), ...trips(weekdays7.slice(0, SPEED_MINIMUMS.tripsPerSlot - 1), 1, 11, 300)];
    const slot = summarizeSpeed([stretch], t, hourOf)[0];
    expect(slot.notMeasured).toBeUndefined();
    expect(slot.kmh.amPeak).toBe(12);
    expect(slot.kmh.midday).toBeNull();
  });

  it("CIV-4074: a run whose own pattern ends on the stretch doesn't count toward its speed; through runs still do", () => {
    const through = trips(weekdays7, 6, 7, 300);
    const lineEnd = trips(weekdays7, 6, 7, 900).map(t => ({ ...t, lineEnd: true as const }));
    const [s] = summarizeSpeed([stretch], dropLineEnds([...through, ...lineEnd]), hourOf, null);
    expect(s.kmh.amPeak).toBe(12);
    expect(s.totalTrips).toBe(through.length);
  });
});

describe('the Speed file (CIV-4070)', () => {
  it('sits beside the route analysis under one name', () => {
    expect(speedFileName('ttc', '504')).toBe(`ttc-504${SPEED_FILE_SUFFIX}`);
    expect(isSpeedFileName('studio-live/runs/1/ttc/ttc-504-speed.json')).toBe(true);
    expect(isSpeedFileName('ttc-504-segments.json')).toBe(false);
  });

  it("keeps live-analyze.sh's shell copy of the name the same", () => {
    const sh = readFileSync(join(import.meta.dirname, '..', '..', 'scripts', 'live', 'live-analyze.sh'), 'utf8');
    expect(sh).toContain(`--speed-summary-out "$DATA/out/$AGENCY-$route${SPEED_FILE_SUFFIX}"`);
  });

  it('counts Monday to Friday only', () => {
    expect(['2026-11-30', '2026-12-04', '2026-12-05', '2026-12-06'].map(isWeekday)).toEqual([true, true, false, false]);
  });
});

describe('the network Speed file (CIV-4070)', () => {
  const stretch = (from: string, kmh: number | null, notMeasured?: 'trips') => ({
    directionId: 0, fromStopId: from, toStopId: `${from}x`, metres: 400, weekdays: 5,
    kmh: { amPeak: kmh, midday: kmh, pmPeak: kmh, evening: kmh }, trips: { amPeak: 9, midday: 9, pmPeak: 9, evening: 9 },
    ...(notMeasured ? { notMeasured } : {}), fromName: from, toName: `${from}x`, coordinates: [[0, 0], [1, 1]] as [number, number][],
  }) as unknown as SpeedFile['stretches'][number];
  const file = (route: string, dates: string[], stretches: SpeedFile['stretches']): SpeedFile =>
    ({ schema: 1, agency: 'sta', route, generatedAt: 'x', timeZone: 'America/Los_Angeles', dates, directionLabels: { 0: 'North' }, stretches });

  it('holds every measured stretch of every route, without lines, in route order', () => {
    const n = speedNetworkFile('sta', [
      file('25', ['2026-11-30'], [stretch('a', 12)]),
      file('4', ['2026-12-01'], [stretch('b', 9), stretch('c', null, 'trips')]),
      file('9', ['2026-12-01'], [stretch('d', null, 'trips')]),
    ], r => (r === '4' ? 'Moran Prairie' : undefined), 'now');
    expect(n.routes.map(r => r.route)).toEqual(['4', '25']);
    expect(n.routes[0]).toMatchObject({ title: 'Moran Prairie', stretches: [{ fromStopId: 'b' }] });
    expect(n.routes[1].title).toBeUndefined();
    expect(n.routes.flatMap(r => r.stretches).some(s => 'coordinates' in s)).toBe(false);
    expect(n.dates).toEqual(['2026-11-30', '2026-12-01']);
    expect(n).toMatchObject({ schema: 1, agency: 'sta', generatedAt: 'now', timeZone: 'America/Los_Angeles' });
  });

  it('has a name no route Speed file can take', () => {
    expect(speedNetworkFileName('sta')).toBe('sta-speed-network.json');
    expect(isSpeedFileName(speedNetworkFileName('sta'))).toBe(false);
  });
});

describe('stuck time (CIV-4070 M4, CIV-4075)', () => {
  it('is on as a trial (CIV-4075)', () => {
    expect(STUCK_TIME.enabled).toBe(true);
  });
  it('counts only the part of a stand-still inside the traversal', () => {
    const spells = [{ stopId: null, along: 0, start: 100, end: 220 }, { stopId: null, along: 0, start: 500, end: 560 }];
    expect(stuckSecIn(spells, 150, 520)).toBe(70 + 20);
    expect(stuckSecIn([], 0, 1000)).toBe(0);
  });
  it('gives minutes per trip and the share of trips stuck per slot, weekends only when asked', () => {
    // 2026-11-04 is a Wednesday, 2026-11-07 a Saturday; hour 17 is the PM peak.
    const mk = (date: string, stuckSec: number): SpeedTraversal => ({ key: 'k', departT: 0, sec: 300, date, stuckSec });
    const n = SPEED_MINIMUMS.tripsPerSlot;
    const list = [...Array.from({ length: n }, (_, i) => mk('2026-11-04', i < 4 ? 150 : 0)), ...Array.from({ length: n }, () => mk('2026-11-07', 600))];
    const wd = summarizeStuck(list, () => 17, false).pmPeak!;
    expect(wd).toEqual({ minPerTrip: 1, share: 0.4, trips: 10 });
    const all = summarizeStuck(list, () => 17, true).pmPeak!;
    expect(all).toEqual({ minPerTrip: 5.5, share: 0.7, trips: 20 });
    expect(summarizeStuck(list.slice(0, 5), () => 17, false).pmPeak).toBeNull();
  });
  it('gives the share of stuck time at a red light with the stop just past it, only when there is some (CIV-4074)', () => {
    const n = SPEED_MINIMUMS.tripsPerSlot;
    const mk = (stuckSec: number, redLightSec: number): SpeedTraversal => ({ key: 'k', departT: 0, sec: 300, date: '2026-11-04', stuckSec, redLightSec });
    const list = Array.from({ length: n }, (_, i) => mk(i < 4 ? 150 : 0, i < 2 ? 150 : 0));
    expect(summarizeStuck(list, () => 17, false).pmPeak).toEqual({ minPerTrip: 1, share: 0.4, trips: 10, redLightShare: 0.5 });
    expect(summarizeStuck(list.map(t => ({ ...t, redLightSec: 0 })), () => 17, false).pmPeak).not.toHaveProperty('redLightShare');
  });
});

describe('tripTimeSec (CIV-6202)', () => {
  const run = (standing: { stopId: string; start: number; end: number }[]) => ({ dep: new Map([['a', 100]]), arr: new Map([['b', 4700]]), standing });
  it('ends when the vehicle starts standing at the last stop, not when it crosses its point 8 minutes later', () => {
    expect(tripTimeSec(run([{ stopId: 'b', start: 4220, end: 4690 }]), 'a', 'b')).toBe(4120);
  });
  it('legitimate: no standing there, or standing at another stop, changes nothing', () => {
    expect(tripTimeSec(run([]), 'a', 'b')).toBe(4600);
    expect(tripTimeSec(run([{ stopId: 'm', start: 2000, end: 2400 }]), 'a', 'b')).toBe(4600);
  });
  it('is null where the run never left the first stop or never reached the last', () => {
    expect(tripTimeSec(run([]), 'x', 'b')).toBeNull();
    expect(tripTimeSec(run([]), 'a', 'x')).toBeNull();
  });
});
