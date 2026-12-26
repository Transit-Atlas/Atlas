import { describe, expect, it } from 'vitest';
import { buildShape } from '../shapeProjection.js';
import { TIME_PERIODS } from '../config.js';
import {
  aggregateSegments, averageWaitSec, bandForHour, classifyTripStops, detectHolds, detectStandStills, headwayBandStat, isTurnBack, standingStillExcess, headwayWindows, percentile, projectRun,
  segmentObservations, stopPassages, type Pattern, type ScheduledRunTimes,
} from '../segmentDelay.js';
import { STUCK_TIME } from '../rules/live.js';

// A straight east-west line along latitude 43.65, ~0.0124 deg lon per km.
const LAT = 43.65;
const lonAt = (m: number) => -79.4 + m / 80_500;
const shape = buildShape([[lonAt(0), LAT], [lonAt(3000), LAT]]);
const pattern: Pattern = {
  id: 's', directionId: 0, shape,
  stops: [{ stopId: 'A', along: 0 }, { stopId: 'B', along: 1000 }, { stopId: 'C', along: 2000 }, { stopId: 'D', along: 3000 }],
};

describe('stopPassages', () => {
  it('interpolates the time a vehicle passed each stop by distance along the shape', () => {
    // 10 m/s, sampled every 60 s from the start of the line
    const samples = Array.from({ length: 6 }, (_, i) => ({ t: 1000 + i * 60, lat: LAT, lon: lonAt(i * 600) }));
    const legs = stopPassages(projectRun(samples, pattern), pattern);
    expect(legs).toHaveLength(1);
    const byStop = Object.fromEntries(legs[0].map(p => [p.stopId, p.t]));
    expect(byStop.B - byStop.A).toBeCloseTo(100, 0);
    expect(byStop.C - byStop.B).toBeCloseTo(100, 0);
  });

  it('drops a fix that implies an impossible speed', () => {
    const samples = [
      { t: 0, lat: LAT, lon: lonAt(900) },
      { t: 60, lat: LAT, lon: lonAt(2500) }, // 1.6 km in 60 s
      { t: 120, lat: LAT, lon: lonAt(1500) },
    ];
    const ids = stopPassages(projectRun(samples, pattern), pattern).flat().map(p => p.stopId);
    expect(ids).toEqual(['B']);
  });

  it('skips stops whose bracketing samples are too far apart in time', () => {
    const samples = [
      { t: 0, lat: LAT, lon: lonAt(500) },
      { t: 600, lat: LAT, lon: lonAt(1500) }, // 10 min gap across B
      { t: 660, lat: LAT, lon: lonAt(2100) },
    ];
    const ids = stopPassages(projectRun(samples, pattern), pattern).flat().map(p => p.stopId);
    expect(ids).toEqual(['C']);
  });

  // Transit-Atlas/Atlas-Internal#2269: a square loop, 1 km a side, that ends at its first stop (Kingston 19).
  const corner = (m: number): { lat: number; lon: number } => {
    const [x, y] = m <= 1000 ? [m, 0] : m <= 2000 ? [1000, m - 1000] : m <= 3000 ? [3000 - m, 1000] : [0, 4000 - m];
    return { lat: LAT + y / 111_320, lon: lonAt(x) };
  };
  const loop: Pattern = {
    id: 'loop', directionId: 0, shape: buildShape([0, 1000, 2000, 3000, 4000].map(m => [corner(m).lon, corner(m).lat] as [number, number])),
    stops: [{ stopId: 'A', along: 0 }, { stopId: 'B', along: 1000 }, { stopId: 'C', along: 2000 }, { stopId: 'D', along: 3000 }, { stopId: 'E', along: 3990 }],
  };
  const drive = (from: number, to: number, t0: number) => Array.from({ length: Math.floor((to - from) / 500) + 1 }, (_, i) => ({ t: t0 + i * 60, ...corner(from + i * 500) }));
  const stopsSeen = (samples: { t: number; lat: number; lon: number }[]) => stopPassages(projectRun(samples, loop), loop).flat().map(p => p.stopId);

  it('keeps a loop trip whose bus waits just short of the stop the loop starts and ends at', () => {
    const parked = [0, 60, 120].map(t => ({ t, ...corner(3960) }));
    expect(stopsSeen([...parked, ...drive(500, 4000, 180)])).toEqual(expect.arrayContaining(['B', 'C', 'D']));
  });

  it('still reads a loop trip first seen on its way in as near its end', () => {
    expect(stopsSeen([{ t: 0, ...corner(3750) }, { t: 30, ...corner(3900) }, { t: 60, ...corner(4000) }])).toEqual(['E']);
  });

  it('never pairs stops across a diversion off the route', () => {
    const samples = [
      { t: 0, lat: LAT, lon: lonAt(900) },
      { t: 60, lat: LAT, lon: lonAt(1100) },
      { t: 120, lat: LAT + 0.0007, lon: lonAt(1500) }, // ~78 m off the line
      { t: 180, lat: LAT, lon: lonAt(1900) },
      { t: 240, lat: LAT, lon: lonAt(2100) },
    ];
    const legs = stopPassages(projectRun(samples, pattern), pattern);
    const obs = segmentObservations(legs, pattern, '2026-10-01');
    expect(obs.map(o => `${o.fromStopId}>${o.toStopId}`)).toEqual([]);
    expect(legs.flat().map(p => p.stopId)).toEqual(['B', 'C']);
  });
});

describe('aggregateSegments', () => {
  it('compares each pass with the timetable time for its band and reports median and 90th percentile', () => {
    const sched: ScheduledRunTimes = new Map([['k', new Map([['A>B', new Map([['midday', 60]])]])]]);
    const obs = Array.from({ length: 10 }, (_, i) => ({
      fromStopId: 'A', toStopId: 'B', directionId: 0, departT: 0, actualSec: 60 + i * 10, date: i < 5 ? '2026-10-01' : '2026-10-02',
    }));
    const [s] = aggregateSegments(obs, sched, () => 'k', () => 12);
    expect(s.bands.midday).toMatchObject({ trips: 10, days: 2, scheduledMedianSec: 60, gainedMedianSec: 45, gainedP90Sec: 80 });
    expect(s.bands.all?.trips).toBe(10);
  });

  it('drops passes on dates with no timetable instead of guessing', () => {
    const sched: ScheduledRunTimes = new Map();
    const obs = [{ fromStopId: 'A', toStopId: 'B', directionId: 0, departT: 0, actualSec: 60, date: '2026-09-01' }];
    expect(aggregateSegments(obs, sched, () => null, () => 12)).toEqual([]);
  });
});

describe('headway adherence', () => {
  it('average wait is half the headway when spacing is perfectly even, and grows with bunching', () => {
    expect(averageWaitSec([300, 300, 300])).toBe(150);
    expect(averageWaitSec([60, 540])).toBeGreaterThan(150);
  });

  const sched = Array.from({ length: 10 }, (_, i) => ({ tripId: `t${i}`, t: i * 300 }));

  it('never turns an unobserved pass into a fake long gap', () => {
    // Perfect service, but trip t5 wasn't seen: the stretch splits around it.
    const seen = new Map(sched.filter(s => s.tripId !== 't5').map(s => [s.tripId, s.t]));
    const wins = headwayWindows(sched, seen, [...seen.values()]);
    expect(wins.map(w => w.actualGaps)).toEqual([[300, 300, 300, 300], [300, 300, 300]]);
    const stat = headwayBandStat(wins.map(w => ({ date: 'd', ...w })))!;
    expect(stat.excessWaitSec).toBe(0);
    expect(stat.withinShare).toBe(1);
  });

  it('splits at a gap over 30 minutes and keeps each side with 4 or more trips (CIV-6202)', () => {
    const at = (times: number[]) => times.map((t, i) => ({ tripId: `b${i}`, t }));
    const gapsOf = (s: { tripId: string; t: number }[]) => headwayWindows(s, new Map(s.map(x => [x.tripId, x.t])), s.map(x => x.t)).map(w => w.actualGaps);
    expect(gapsOf(at([0, 600, 1200, 1800, 5400, 6000, 6600, 7200]))).toEqual([[600, 600, 600], [600, 600, 600]]);
    expect(gapsOf(at([0, 600, 5400, 6000, 6600, 7200]))).toEqual([[600, 600, 600]]); // 2 trips before the break: too few
    expect(gapsOf(at([0, 1800, 3600, 5400]))).toEqual([[1800, 1800, 1800]]); // exactly 30 minutes is still a headway
    expect(gapsOf(at([0, 2400, 4800, 7200]))).toEqual([]); // service every 40 minutes stays unmeasured
  });

  it('measures bunching as extra wait', () => {
    const seen = new Map(sched.map(s => [s.tripId, s.tripId === 't1' ? 30 : s.t]));
    const [w] = headwayWindows(sched, seen, [...seen.values()]);
    const stat = headwayBandStat([{ date: 'd', ...w }])!;
    expect(stat.excessWaitSec).toBeGreaterThan(0);
    expect(stat.withinShare).toBeLessThan(1);
  });

  it('grades each window against its own schedule', () => {
    const even = (gap: number) => ({ date: 'd', actualGaps: [gap, gap, gap], scheduledGaps: [gap, gap, gap] });
    const stat = headwayBandStat([even(240), even(600)])!;
    expect(stat.withinShare).toBe(1);
    expect(stat.excessWaitSec).toBe(0);
  });

  it('reports the range 8 in 10 actual gaps fall in (nearest-rank 10th to 90th percentile)', () => {
    // 20 gaps: 60, 120, ..., 1200 s across two windows
    const gaps = Array.from({ length: 20 }, (_, i) => (i + 1) * 60);
    const stat = headwayBandStat([
      { date: 'a', actualGaps: gaps.slice(0, 10), scheduledGaps: [300, 300] },
      { date: 'b', actualGaps: gaps.slice(10), scheduledGaps: [300, 300] },
    ])!;
    expect(stat.gapP10Sec).toBe(120); // 2nd of 20
    expect(stat.gapP90Sec).toBe(1080); // 18th of 20
    expect(stat.scheduledP10Sec).toBe(300);
    expect(stat.scheduledP90Sec).toBe(300);
    expect(stat.days).toBe(2);
  });

  it('reports the timetable\'s own range when a period mixes headways', () => {
    const stat = headwayBandStat([{ date: 'd', actualGaps: [500, 600, 800], scheduledGaps: [480, 600, 600, 840, 840] }])!;
    expect(stat.scheduledP10Sec).toBe(480);
    expect(stat.scheduledP90Sec).toBe(840);
  });

  it('keeps an even service\'s range tight around the scheduled gap', () => {
    const stat = headwayBandStat([{ date: 'd', actualGaps: [300, 300, 300, 300], scheduledGaps: [300, 300, 300, 300] }])!;
    expect(stat.gapP10Sec).toBe(300);
    expect(stat.gapP90Sec).toBe(300);
  });

  it('returns null extra wait when there is nothing to measure', () => {
    expect(headwayBandStat([])).toBeNull();
  });
});

describe('helpers', () => {
  it('time bands are Atlas\'s shared periods, so the card matches the map', () => {
    for (const p of TIME_PERIODS) {
      expect(bandForHour(p.startHour)).toBe(p.key);
      expect(bandForHour(p.endHour - 1)).toBe(p.key);
    }
    expect(bandForHour(6)).toBe('amPeak');
    expect(bandForHour(9)).toBe('midday');
    expect(bandForHour(16)).toBe('pmPeak');
    expect(bandForHour(23)).toBe('late');
    expect(bandForHour(2)).toBe('overnight');
    expect(bandForHour(25)).toBe('late'); // GTFS 25:00 = 1 a.m.
    expect(bandForHour(5)).toBe('overnight');
  });
  it('percentile uses nearest rank', () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  });
});

describe('detectHolds', () => {
  it('finds a 2+ minute stop at a stop, and ignores a short dwell', () => {
    const at = (m: number, t: number) => ({ t, lat: LAT, lon: lonAt(m) });
    const held = [at(900, 0), at(995, 60), at(1000, 120), at(1005, 180), at(1300, 240)];
    expect(detectHolds(projectRun(held, pattern), pattern)).toEqual([{ stopId: 'B', start: 60, end: 180 }]);
    const dwell = [at(900, 0), at(1000, 60), at(1400, 120)];
    expect(detectHolds(projectRun(dwell, pattern), pattern)).toEqual([]);
  });

  it('only reports a stop when the vehicle sat near one', () => {
    const at = (m: number, t: number) => ({ t, lat: LAT, lon: lonAt(m) });
    const midBlock = [at(1500, 0), at(1500, 60), at(1505, 120), at(1510, 180)];
    expect(detectHolds(projectRun(midBlock, pattern), pattern)).toEqual([]);
  });
});

describe('detectStandStills (CIV-4070 M4)', () => {
  const at = (m: number, t: number) => ({ t, lat: LAT, lon: lonAt(m) });
  it('keeps a mid-block stand-still with no stop, and names the stop for one at a stop', () => {
    const run = [at(900, 0), at(995, 60), at(1000, 120), at(1005, 180), at(1300, 240), at(1500, 300), at(1500, 360), at(1505, 420), at(1510, 480), at(1900, 540)];
    const found = detectStandStills(projectRun(run, pattern), pattern);
    expect(found.map(s => [s.stopId, s.start, s.end])).toEqual([['B', 60, 180], [null, 300, 480]]);
    expect(Math.abs(found[1].along - 1505)).toBeLessThan(2);
  });
  it('a shorter minimum and a looser stop distance change what counts', () => {
    const run = [at(1440, 0), at(1450, 60), at(1700, 120)];
    expect(detectStandStills(projectRun(run, pattern), pattern)).toEqual([]);
    const opts = { minSec: 60, stillM: STUCK_TIME.stillM, nearM: 600, maxPerpM: 50, maxGapSec: 150 };
    expect(detectStandStills(projectRun(run, pattern), pattern, opts).map(s => s.stopId)).toEqual(['B']);
  });
});

describe('classifyTripStops', () => {
  // Five stops 1 km apart, 2 min apart in the timetable.
  const base = {
    stopIds: ['A', 'B', 'C', 'D', 'E'], stopAlong: [0, 1000, 2000, 3000, 4000],
    scheduledT: [0, 120, 240, 360, 480], feedDown: () => false,
  };
  const pass = (entries: [string, number][]) => new Map(entries);
  const ping = (t: number, along: number | null) => ({ t, along });

  it('a trip nobody reported is "not seen" only with a healthy feed and no unlisted cars about', () => {
    expect(classifyTripStops({ ...base, passT: pass([]), pings: [] })).toEqual(Array(5).fill('not_seen'));
    expect(classifyTripStops({ ...base, passT: pass([]), pings: [], feedDown: t => t === 360 })).toEqual(Array(5).fill('feed_gap'));
    expect(classifyTripStops({ ...base, passT: pass([]), pings: [], unlistedCover: true })).toEqual(Array(5).fill('unlisted_cover'));
  });

  it('judges a late join by where the car first appears on the route, not by timetable times', () => {
    // First seen 2.5 km along: A and B were never served by this car (a short turn elsewhere).
    const args = { ...base, passT: pass([['C', 300], ['D', 420], ['E', 540]]), pings: [ping(250, 2500), ping(310, 2100), ping(540, 4000)] };
    expect(classifyTripStops(args).slice(0, 2)).toEqual(['joined_late', 'joined_late']);
    // Only when the car finished its previous trip right by stop A did it start at the start.
    expect(classifyTripStops({ ...args, startedAtFirstStop: true }).slice(0, 2)).toEqual(['timing_gap', 'timing_gap']);
  });

  it('ignores early reports from a car still running the other way on its previous trip', () => {
    // Took this trip number at 3.5 km while heading back towards A, then ran A -> E.
    const pings = [ping(-300, 3500), ping(-200, 2000), ping(-100, 500), ping(0, 0), ping(130, 1100), ping(480, 4000)];
    const res = classifyTripStops({ ...base, passT: pass([['B', 120], ['E', 480]]), pings });
    expect(res[0]).toBe('timing_gap');
  });

  it('stops beyond the car\'s last position on the route are "stopped reporting"; a quiet spell it came back from is not', () => {
    expect(classifyTripStops({ ...base, passT: pass([['A', 0], ['B', 120]]), pings: [ping(0, 0), ping(60, 500), ping(170, 1700)] }))
      .toEqual(['ran', 'ran', 'timing_gap', 'stopped_reporting', 'stopped_reporting']);
    expect(classifyTripStops({ ...base, passT: pass([['A', 0], ['E', 480]]), pings: [ping(0, 0), ping(60, 500), ping(480, 4000)] }))
      .toEqual(['ran', 'timing_gap', 'quiet_spell', 'quiet_spell', 'ran']);
  });

  it('labels untimed stops during a detour as off route, and stops after a turn-back separately', () => {
    const pings = [0, 60, 120, 180, 240, 300, 360, 420, 480].map(t => ping(t, t * 8.3));
    expect(classifyTripStops({ ...base, passT: pass([['A', 0], ['B', 120], ['E', 480]]), pings, offRoute: [[200, 380]] }).slice(2, 4))
      .toEqual(['off_route', 'off_route']);
    expect(classifyTripStops({ ...base, passT: pass([['A', 0], ['B', 120]]), pings: pings.slice(0, 3), startedOtherTripAfterIndex: 1 }).slice(2))
      .toEqual(['started_other_trip', 'started_other_trip', 'started_other_trip']);
  });
});

describe('isTurnBack', () => {
  const ok = {
    metresFromRouteEnd: 3000, nextTripSameDirection: false, gapSec: 300, distanceM: 100,
    reversedM: 600, overlappingCars: false, offRouteBeforeEnd: false,
  };
  it('needs the opposite direction, distance from the route end, and an actual reversal', () => {
    expect(isTurnBack(ok)).toBe(true);
    expect(isTurnBack({ ...ok, nextTripSameDirection: true })).toBe(false); // trip-number change
    expect(isTurnBack({ ...ok, metresFromRouteEnd: 400 })).toBe(false); // terminal loop
    expect(isTurnBack({ ...ok, reversedM: 0 })).toBe(false); // took the next trip number but didn't head back
    expect(isTurnBack({ ...ok, overlappingCars: true })).toBe(false); // two cars on one trip number
    expect(isTurnBack({ ...ok, offRouteBeforeEnd: true })).toBe(false); // a detour, not a turn-back
  });
  it('counts late cars too (no "stopped before its scheduled end" rule)', () => {
    expect(isTurnBack(ok)).toBe(true);
  });
});

describe('standingStillExcess', () => {
  const ok = {
    start: 5000, end: 5300, runFirst: 1000, runLast: 9000, stopIndex: 10, patternStops: 40,
    nearCarhouse: false, scheduledStart: 1000, scheduledEnd: 9000, scheduledDwellSec: 60,
  };
  it('counts only time beyond the timetable dwell, away from trip changes, ends and carhouses (blocker 4)', () => {
    expect(standingStillExcess(ok)).toBe(240);
    expect(standingStillExcess({ ...ok, runLast: 5500 })).toBeNull(); // car left the feed / changed trip soon after
    expect(standingStillExcess({ ...ok, start: 1200 })).toBeNull(); // right after a trip change
    expect(standingStillExcess({ ...ok, stopIndex: 1 })).toBeNull(); // pattern end
    expect(standingStillExcess({ ...ok, nearCarhouse: true })).toBeNull();
    expect(standingStillExcess({ ...ok, end: 9500, runLast: 20000 })).toBeNull(); // outside the trip's span
    expect(standingStillExcess({ ...ok, scheduledDwellSec: 240 })).toBeNull(); // only 60 s over the timetable
  });
});
