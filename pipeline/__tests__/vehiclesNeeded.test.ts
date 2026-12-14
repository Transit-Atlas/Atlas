import { describe, expect, it } from 'vitest';
import { concurrentAt, tripRunsForDay, vehiclesForHeadway } from '../vehiclesNeeded.js';
import { periodPatterns } from '../vehiclePatterns.js';
import { cycleMin } from '../vehicleTargets.js';

// CIV-5677: the per-route model (routePeriodVehicles and its helpers) had no production caller and
// is gone; these tests read tripRunsForDay into periodPatterns, the live path. Short turns, branches,
// interlined blocks and the no-block fallback are covered in vehiclePatterns.test.ts.

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

/** A minimal feed: each trip is [id, route, dir, block, first stop, last stop, start min, end min]. */
function feed(trips: Array<[string, string, string | null, string | null, string, string, number, number]>, service = 'WK') {
  return {
    trips: trips.map(([trip_id, route_id, dir, block]) => ({
      trip_id, route_id, service_id: service,
      ...(dir != null ? { direction_id: dir } : {}),
      ...(block != null ? { block_id: block } : {}),
    })),
    stopTimes: trips.flatMap(([trip_id, , , , a, b, s, e]) => [
      { trip_id, stop_id: a, stop_sequence: '1', arrival_time: hhmm(s), departure_time: hhmm(s) },
      { trip_id, stop_id: 'MID', stop_sequence: '2', arrival_time: '', departure_time: '' },
      { trip_id, stop_id: b, stop_sequence: '3', arrival_time: hhmm(e), departure_time: hhmm(e) },
    ]),
  };
}

/** Out-and-back blocks: each block alternates A->B (25 min) and B->A (25 min) with 5 min layover, a 60 min cycle. */
function outAndBack(route: string, blocks: number, headway: number, from: number, to: number, prefix = '') {
  const rows: Array<[string, string, string | null, string | null, string, string, number, number]> = [];
  for (let b = 0; b < blocks; b++) {
    let n = 0;
    for (let t = from + b * headway; t < to; t += 60) {
      rows.push([`${prefix}${route}-${b}-${n++}`, route, '0', `${prefix}blk${b}`, 'A', 'B', t, t + 25]);
      rows.push([`${prefix}${route}-${b}-${n++}`, route, '1', `${prefix}blk${b}`, 'B', 'A', t + 30, t + 55]);
    }
  }
  return rows;
}

const MIDDAY = { start: 9 * 60, end: 15 * 60 };

describe('vehiclesForHeadway', () => {
  it('rounds up and treats an exact multiple as exact', () => {
    expect(vehiclesForHeadway(60, 10)).toBe(6);
    expect(vehiclesForHeadway(61, 10)).toBe(7);
    expect(vehiclesForHeadway(0.3 * 3 * 100, 30)).toBe(3);
  });
  it('is null without a cycle or a headway', () => {
    expect(vehiclesForHeadway(null, 10)).toBeNull();
    expect(vehiclesForHeadway(60, 0)).toBeNull();
  });
});

describe('trip runs into patterns', () => {
  it('reads a loop (one direction) as one trip plus layover', () => {
    const rows: Array<[string, string, string | null, string | null, string, string, number, number]> = [];
    for (let i = 0; i < 8; i++) rows.push([`l${i}`, 'L', '0', 'B1', 'T', 'T', 540 + i * 45, 540 + i * 45 + 40]);
    const [p] = periodPatterns(tripRunsForDay(feed(rows), new Set(['WK'])), MIDDAY).patterns;
    expect(cycleMin(p, { kind: 'schedule' })).toBe(45);
    expect(p.scheduledVehicles).toBe(1);
  });

  it('works with no direction_id: the reversed terminals pair the two directions', () => {
    const rows = outAndBack('N', 3, 20, 540, 900).map(r => [r[0], r[1], null, r[3], r[4], r[5], r[6], r[7]] as typeof r);
    const runs = tripRunsForDay(feed(rows), new Set(['WK']));
    expect(runs.every(r => r.directionId === null)).toBe(true);
    const { patterns } = periodPatterns(runs, MIDDAY);
    expect(patterns).toHaveLength(1);
    expect(cycleMin(patterns[0], { kind: 'schedule' })).toBe(60);
    expect(patterns[0].pairedBy).toBe('terminals');
    expect(patterns[0].scheduledBasis).toBe('blocks');
    expect(patterns[0].scheduledVehicles).toBe(3);
  });
});

describe('frequencies.txt trips', () => {
  it('expands each window into runs with no block and counts the runs open at the midpoint', () => {
    const f = feed([['ft', 'Q', '0', 'blk', 'A', 'B', 600, 640]]);
    const runs = tripRunsForDay({ ...f, frequencies: [{ trip_id: 'ft', start_time: '10:00:00', end_time: '12:00:00', headway_secs: '600' }] }, new Set(['WK']));
    expect(runs).toHaveLength(12);
    expect(runs.every(r => r.blockId === null)).toBe(true);
    const [p] = periodPatterns(runs, MIDDAY).patterns;
    expect(p.runningMin).toBe(40);
    expect(p.layoverMin).toBeNull();
    expect(p.pairedBy).toBe('one way');
    // At noon the 11:20 run has just ended (12:00): 3 on the road.
    expect(p.scheduledVehicles).toBe(3);
  });
});

describe('inactive days', () => {
  it('leaves out trips whose service does not run that day', () => {
    expect(tripRunsForDay(feed(outAndBack('P', 2, 30, 600, 700), 'SAT'), new Set(['WK']))).toEqual([]);
  });
});

describe('concurrentAt', () => {
  it('counts an interval open at t (start <= t < end)', () => {
    expect(concurrentAt([[0, 100], [100, 200], [50, 150]], 100)).toBe(2);
    expect(concurrentAt([[0, 100]], 100)).toBe(0);
  });
});
