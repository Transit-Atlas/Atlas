import { describe, expect, it } from 'vitest';
import { addSnapshot, gapExtremes, lineModel, liveGaps, liveTripDirections, positionsSnapshot, RECENT_WINDOW_SEC, placeOnLine, withStats } from '../livePerformance';
import type { SegmentDelayData, SegmentDelaySegment } from '../segmentDelayView';

// Five stops along latitude 43.65, ~800 m apart, westbound (direction 0).
const LAT = 43.65;
const lon = (i: number) => -79.36 - i * 0.01;
const band = (trips: number, actualSec: number, gainedSec = 0) => ({
  trips, days: 15, firstDate: 'a', lastDate: 'b', actualMedianSec: actualSec, scheduledMedianSec: actualSec - gainedSec, gainedMedianSec: gainedSec, gainedP90Sec: gainedSec + 20,
});
const seg = (i: number, trips: number, gained = 0): SegmentDelaySegment => ({
  fromStopId: `S${i}`, toStopId: `S${i + 1}`, fromName: `King St at Stop ${i}`, toName: `King St at Stop ${i + 1}`,
  directionId: 0, terminal: i === 0, bands: { all: band(trips, 120, gained) },
  coordinates: [[lon(i), LAT], [lon(i + 1), LAT]],
});
const gapStat = (sched: number, typical: number, p10: number, p90: number) => ({
  gaps: 100, days: 15, scheduledMedianGapSec: sched, actualMedianGapSec: typical, withinShare: 0.5, excessWaitSec: 60, gapP10Sec: p10, gapP90Sec: p90,
});
const data = {
  agency: 'ttc', route: '504', generatedAt: '', dates: Array.from({ length: 15 }, (_, i) => `d${i}`), observations: 0,
  directionLabels: { 0: 'Westbound' },
  // A branch stub (B1) with few trips must not become the line.
  segments: [seg(0, 600), seg(1, 600, 45), seg(2, 600), seg(3, 600), { ...seg(1, 50), toStopId: 'B1', toName: 'Branch at Stub' }],
  headways: [1, 2, 3].map(i => ({ stopId: `S${i}`, stopName: `King St at Stop ${i}`, directionId: 0, coordinates: [], bands: { all: gapStat(300, 240, 60, 600) } })),
  tripDirections: { 0: ['t1', 't2', 't3'], 1: ['other'] },
} as unknown as SegmentDelayData & { tripDirections: Record<string, string[]> };

describe('livePerformance', () => {
  it('follows the busiest stop pairs to build the line', () => {
    const line = lineModel(data, 0)!;
    expect(line.stops.map(s => s.stopId)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4']);
    expect(line.sharedStreet).toBe('King St');
  });

  it('places a point on the line and refuses one far off it', () => {
    const line = lineModel(data, 0)!;
    const p = placeOnLine(line, [(lon(2) + lon(3)) / 2, LAT])!;
    expect(p.segIndex).toBe(2);
    expect(p.frac).toBeCloseTo(0.5, 1);
    expect(placeOnLine(line, [lon(2), LAT + 0.01])).toBeNull();
  });

  // Snapshots once a minute; cars move one stop pair (0.01 deg lon) every 2 min.
  const snap = (t: number, cars: [string, string, number][]) => ({ capturedAt: t, v: cars.map(([id, trip, at]) => [id, trip, LAT, lon(at), t] as [string, string, number, number, number]) });

  it('measures how long ago the car ahead passed the car behind, front car first', () => {
    const line = lineModel(data, 0)!;
    const stops = withStats(line, 'all');
    const t0 = 10_000;
    // Car a passes stop position 2 at t0+240 s; car b is there at t0+480 s: a 4 min gap.
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => snap(t0 + k * 60, [
      ['a', 't1', 0 + k * 0.5],
      ...(k >= 4 ? [['b', 't2', (k - 4) * 0.5] as [string, string, number]] : []),
      ['c', 'other', 2], // the other direction's trip: ignored
    ]));
    const g = liveGaps(data, line, stops, 'all', snaps, t0 + 8 * 60)!;
    expect(g.incomplete).toBeUndefined();
    expect(g.cars).toBe(2);
    expect(g.gapsMin).toEqual([4]);
    expect(g.scheduledSec).toBe(300);
  });

  it('gives the same reading when one stops list is shared across calls, and changes neither it nor the snapshots (CIV-3648)', () => {
    // LiveRoutePerformance builds the line's stops once and reuses them for the whole line, each row and the second look.
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => snap(t0 + k * 60, [
      ['a', 't1', 0 + k * 0.5],
      ...(k >= 4 ? [['b', 't2', (k - 4) * 0.5] as [string, string, number]] : []),
      ...(k >= 6 ? [['n', 'new', 1 + (k - 6) * 0.5] as [string, string, number]] : []),
      ['c', 'other', 2],
    ]));
    const sharedStops = withStats(line, 'all');
    const stopsBefore = structuredClone(sharedStops);
    const snapsBefore = structuredClone(snaps);
    const optsList = [
      { skipUnseenAdded: true, countFewCars: true, wholeLine: true },
      { skipUnseenAdded: true, countFewCars: true, wholeLine: true, rowSubset: true },
      { countFewCars: true },
      {},
    ];
    for (const opts of optsList) for (const at of [t0, t0 + 240, t0 + 480]) {
      const subsets = [snaps, snaps.map(sn => ({ ...sn, v: sn.v.filter(e => e[0] !== 'b') }))];
      for (const s of subsets) {
        expect(liveGaps(data, line, sharedStops, 'all', s, at, opts)).toEqual(liveGaps(data, line, withStats(line, 'all'), 'all', s, at, opts));
        // Called twice on the same inputs: the same answer, so caching the page's own reading is safe.
        expect(liveGaps(data, line, sharedStops, 'all', s, at, opts)).toEqual(liveGaps(data, line, sharedStops, 'all', s, at, opts));
      }
    }
    expect(sharedStops).toEqual(stopsBefore);
    expect(snaps).toEqual(snapsBefore);
  });

  it('keeps a gap under a minute to the second, so the card can say "30 sec" (CIV-2021)', () => {
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    // Car a passed position 1 at t0+120 s; car b is there at t0+150 s: 30 s behind.
    const snaps = [snap(t0, [['a', 't1', 0]]), snap(t0 + 120, [['a', 't1', 1]]), { capturedAt: t0 + 150, v: [['a', 't1', LAT, lon(1.25), t0 + 150], ['b', 't2', LAT, lon(1), t0 + 150]] as [string, string, number, number, number][] }];
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, t0 + 150, { countFewCars: true })!.gapsMin).toEqual([0.5]);
  });

  it('leaves a gap unknown when the car ahead was never seen passing', () => {
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    const snaps = [snap(t0, [['a', 't1', 3], ['b', 't2', 1.5]])];
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, t0)!.gapsMin).toEqual([null]);
  });

  it('uses the analysis\'s shared-section stops', () => {
    const pooled = gapStat(300, 240, 60, 600);
    const withSection = { ...data, sharedSection: { 0: { stops: ['S1', 'S2', 'S3'], bands: { all: pooled } } } } as typeof data;
    const line = lineModel(withSection, 0)!;
    expect(line.stops.filter(s => s.shared).map(s => s.stopId)).toEqual(['S1', 'S2', 'S3']);
  });

  it('does not guess a passing time between reports more than 2½ min apart', () => {
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    // Car a reported at stop position 1 and next at 4, 5 min later; car b is now at 2.5.
    const snaps = [
      snap(t0, [['a', 't1', 1]]),
      snap(t0 + 300, [['a', 't1', 4], ['b', 't2', 2.5]]),
    ];
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, t0 + 300)!.gapsMin).toEqual([null]);
  });

  it('shows no gap rather than 0 when clocks disagree (car ahead passed "after" now)', () => {
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    const snaps = [
      { capturedAt: t0, v: [['a', 't1', LAT, lon(2), t0 + 30]] as [string, string, number, number, number][] },
      { capturedAt: t0 + 60, v: [['a', 't1', LAT, lon(3), t0 + 90], ['b', 't2', LAT, lon(2.5), t0 + 40]] as [string, string, number, number, number][] },
    ];
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, t0 + 60)!.gapsMin).toEqual([null]);
  });

  it('marks the feed incomplete when an unlisted car on the section has too few reports to place', () => {
    const line = lineModel(data, 0)!;
    const snaps = [snap(1_000, [['a', 't1', 3.5], ['b', 't2', 1.5], ['x', '-99', 2.5]])];
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, 1_000)!.incomplete).toBe(true);
  });

  it('measures staleness from each car\'s own report time', () => {
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    const snaps = [{ capturedAt: t0, v: [['a', 't1', LAT, lon(3), t0], ['b', 't2', LAT, lon(1.5), t0 - 200]] as [string, string, number, number, number][] }];
    // b's report is 200 s old: left out, leaving one car.
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, t0)).toBeNull();
  });

  it('marks the feed incomplete when the newest snapshot is old', () => {
    const line = lineModel(data, 0)!;
    const snaps = [snap(1_000, [['a', 't1', 3], ['b', 't2', 1.5]])];
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, 1_000 + 600)!.incomplete).toBe(true);
  });

  it('marks the feed incomplete when a moving car on the section has a trip whose direction can\'t be told', () => {
    const line = lineModel(data, 0)!;
    // Moving, but back and forth: direction can't be told.
    const snaps = [0, 1, 2].map(k => snap(1_000 + k * 60, [['a', 't1', 3.5], ['b', 't2', 1.5], ['x', 'unlisted', k === 1 ? 2.8 : 2.5]]));
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', snaps, 1_120)!.incomplete).toBe(true);
  });

  it('counts an unlisted car that is moving forward along this line, and ignores a parked one', () => {
    const line = lineModel(data, 0)!;
    const t0 = 10_000;
    const snaps = [0, 1, 2, 3].map(k => snap(t0 + k * 60, [
      ['a', 't1', 3 + k * 0.1],
      ['bus', '-123', 2 + k * 0.1], // unlisted, ~250 m forward in 3 min
      ['parked', '-456', 2.5], // unlisted, not moving
    ]));
    const g = liveGaps(data, line, withStats(line, 'all'), 'all', snaps, t0 + 180)!;
    expect(g.incomplete).toBeUndefined();
    expect(g.cars).toBe(2);
  });

  it('the Live card runs each branch row with rowSubset, so the fix stays wired in (#1895, CIV-3174)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../apps/live/components/LiveRoutePerformance.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/liveGaps\([^;]*rowSubset: true[^;]*\)/);
  });

  it('marks the feed incomplete when fewer than half the scheduled cars are placed', () => {
    // 4 shared stop pairs of 10 min each, every 5 min: 8 cars expected, 2 placed.
    const slow = { ...data, segments: data.segments.map(s => ({ ...s, bands: { all: { ...s.bands.all!, actualMedianSec: 600 } } })) } as typeof data;
    const line = lineModel(slow, 0)!;
    const snaps = [snap(1_000, [['a', 't1', 3.5], ['b', 't2', 1.5]])];
    expect(liveGaps(slow, line, withStats(line, 'all'), 'all', snaps, 1_000)!.incomplete).toBe(true);
  });

  it('measures one card row\'s cars without counting them against the whole route (#1895)', () => {
    // The same 2 of 8 cars, but as one branch row's cars picked from a whole-line result that passed the check.
    const slow = { ...data, segments: data.segments.map(s => ({ ...s, bands: { all: { ...s.bands.all!, actualMedianSec: 600 } } })) } as typeof data;
    const line = lineModel(slow, 0)!;
    const snaps = [snap(1_000, [['a', 't1', 3.5], ['b', 't2', 1.5]])];
    const g = liveGaps(slow, line, withStats(line, 'all'), 'all', snaps, 1_000, { rowSubset: true })!;
    expect(g.incomplete).toBeUndefined();
    expect(g.cars).toBe(2);
  });

  it('returns nothing with fewer than two placed cars', () => {
    const line = lineModel(data, 0)!;
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', [snap(5, [['a', 't1', 2]])], 5)).toBeNull();
  });

  it('returns the count with no gaps for fewer than two cars when asked (the Live card, CIV-893)', () => {
    const line = lineModel(data, 0)!;
    expect(liveGaps(data, line, withStats(line, 'all'), 'all', [snap(5, [['a', 't1', 2]])], 5, { countFewCars: true })).toEqual({ cars: 1, carIds: ['a'], gapsMin: [], scheduledSec: 300 });
  });

  it('skips an unlisted car seen only once instead of marking the feed incomplete when asked', () => {
    const line = lineModel(data, 0)!;
    const snaps = [snap(1_000, [['a', 't1', 3.5], ['b', 't2', 1.5], ['x', '-99', 2.5]])];
    const g = liveGaps(data, line, withStats(line, 'all'), 'all', snaps, 1_000, { skipUnseenAdded: true })!;
    expect(g.incomplete).toBeUndefined();
    expect(g.cars).toBe(2);
  });
});

describe('"Right now" over the whole route (CIV-899)', () => {
  // The last stop pair carries fewer recorded trips, so it falls outside the shared section; the
  // timetable there is every 10 min against every 5 on the rest. B1 is a recorded branch heading north.
  const wl = {
    ...data,
    segments: [seg(0, 600), seg(1, 600), seg(2, 600), seg(3, 300), { ...seg(1, 50), toStopId: 'B1', toName: 'Branch at Stub', coordinates: [[lon(1), LAT], [lon(1), LAT + 0.01]] }],
    headways: [1, 2, 3].map(i => ({ stopId: `S${i}`, stopName: `King St at Stop ${i}`, directionId: 0, coordinates: [], bands: { all: gapStat(i === 3 ? 600 : 300, 240, 60, 600) } })),
  } as typeof data;
  const at = (t: number, cars: [string, string, number, number?][]) => ({ capturedAt: t, v: cars.map(([id, trip, x, dLat = 0]) => [id, trip, LAT + dLat, lon(x), t] as [string, string, number, number, number]) });
  const t0 = 50_000;

  it('counts a car past the shared section and measures its gap', () => {
    const line = lineModel(wl, 0)!;
    expect(line.stops[4].shared).toBe(false);
    // a reaches 3.5 (outside the shared section); b, 4 min behind, is at 1.5.
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => at(t0 + k * 60, [['a', 't1', k * 0.5], ...(k >= 4 ? [['b', 't2', (k - 4) * 0.5] as [string, string, number]] : [])]));
    expect(liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { countFewCars: true })!.cars).toBe(1);
    const g = liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { wholeLine: true })!;
    expect(g.cars).toBe(2);
    expect(g.gapsMin).toEqual([4]);
    expect(g.gapsSchedSec).toEqual([300]);
    expect(g.scheduledRangeSec).toEqual([300, 600]);
  });

  it('judges a gap against the timetable where the car behind is', () => {
    const line = lineModel(wl, 0)!;
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => at(t0 + k * 60, [['a', 't1', 1 + k * 0.4], ['b', 't2', 0.4 + k * 0.4]]));
    const g = liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { wholeLine: true })!;
    expect(g.gapsMin).toEqual([2]);
    expect(g.gapsSchedSec).toEqual([600]);
  });

  it('keeps a car off every recorded street (a new diversion) in the count, with no gap claimed either side', () => {
    const line = lineModel(wl, 0)!;
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => at(t0 + k * 60, [['a', 't1', k * 0.5], ['c', 't3', 2.5, 0.003], ...(k >= 4 ? [['b', 't2', (k - 4) * 0.5] as [string, string, number]] : [])]));
    const g = liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { wholeLine: true })!;
    expect(g.incomplete).toBeUndefined();
    expect(g.cars).toBe(3);
    expect(g.gapsMin).toEqual([null, null]);
  });

  it('counts a trip the analysis\'s timetable doesn\'t list once the map knows its direction, even off the line', () => {
    const line = lineModel(wl, 0)!;
    // n is on a new trip, parked off the recorded streets: without its direction it would never count.
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => at(t0 + k * 60, [['a', 't1', k * 0.5], ['n', 'new1', 2.5, 0.003], ...(k >= 4 ? [['b', 't2', (k - 4) * 0.5] as [string, string, number]] : [])]));
    expect(liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { wholeLine: true, skipUnseenAdded: true })!.cars).toBe(2);
    const g = liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { wholeLine: true, skipUnseenAdded: true, extraTrips: new Set(['new1']) })!;
    expect(g.cars).toBe(3);
    expect(g.gapsMin).toEqual([null, null]);
  });

  it('counts a car on a recorded branch without putting it between the line\'s cars', () => {
    const line = lineModel(wl, 0)!;
    const snaps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => at(t0 + k * 60, [['a', 't1', k * 0.5], ['c', 't3', 1, 0.005], ...(k >= 4 ? [['b', 't2', (k - 4) * 0.5] as [string, string, number]] : [])]));
    const g = liveGaps(wl, line, withStats(line, 'all'), 'all', snaps, t0 + 420, { wholeLine: true })!;
    expect(g.cars).toBe(3);
    expect(g.gapsMin).toEqual([4]);
  });
});

describe('rolling buffer of the map\'s polls (CIV-893)', () => {
  const v = (id: string, at: number, tsEpoch: number | null) => ({ id, tripId: 't1', lat: LAT, lon: lon(at), tsEpoch });

  it('uses each car\'s own report time, or the poll time when the feed gives none', () => {
    expect(positionsSnapshot([v('a', 1, 90), v('b', 2, null)], 100).v.map(c => c[4])).toEqual([90, 100]);
  });

  it('adds a poll only when something changed, and drops polls older than 30 min', () => {
    const first = positionsSnapshot([v('a', 1, 90)], 100);
    let buf = addSnapshot([], first);
    // Same cars and places, rebuilt in a different order: not a new poll.
    expect(addSnapshot(buf, positionsSnapshot([v('a', 1, 90)], 115))).toBe(buf);
    buf = addSnapshot(buf, positionsSnapshot([v('a', 2, 105)], 115));
    expect(buf).toHaveLength(2);
    buf = addSnapshot(buf, positionsSnapshot([v('a', 3, 2_000)], 100 + RECENT_WINDOW_SEC + 10));
    expect(buf.map(s => s.capturedAt)).toEqual([115, 100 + RECENT_WINDOW_SEC + 10]);
  });
});

describe('directions for trips the analysis doesn\'t list (CIV-899)', () => {
  it('pairs the map\'s direction numbers with the analysis\'s from vehicles both know', () => {
    // The map's 1 is the analysis's 0 (TTC numbers them the other way round).
    const vs = [{ tripId: 't1', directionId: 1 }, { tripId: 't2', directionId: 1 }, { tripId: 'other', directionId: 0 }, { tripId: 'new1', directionId: 1 }, { tripId: 'new2', directionId: 0 }, { tripId: 'new3', directionId: null }];
    const out = liveTripDirections(vs, { 0: ['t1', 't2'], 1: ['other'] });
    expect([...out.get(0)!]).toEqual(['new1']);
    expect([...out.get(1)!]).toEqual(['new2']);
  });

  it('pairs nothing when the map\'s directions don\'t line up with the analysis\'s', () => {
    const vs = [{ tripId: 't1', directionId: 1 }, { tripId: 'other', directionId: 1 }, { tripId: 'new1', directionId: 1 }];
    expect(liveTripDirections(vs, { 0: ['t1'], 1: ['other'] }).size).toBe(0);
  });
});

describe('the route card\'s longest and shortest gap (CIV-2045)', () => {
  it('gives the vehicles\' longest and shortest spacing with no verdict: that is judged at stops (CIV-3735)', () => {
    expect(gapExtremes({ gapsMin: [9, 3, 1.5], gapsSchedSec: [240, 240, 600], scheduledSec: 600 })).toEqual({ longest: { min: 9 }, shortest: { min: 1.5 }, rangeFrom: 1.5 });
    expect(gapExtremes({ gapsMin: [9, 3], gapsSchedSec: [600, 600], scheduledSec: 600 })).toEqual({ longest: { min: 9 }, shortest: { min: 3 }, rangeFrom: 3 });
  });
  it('shows nothing unless more than half the gaps were measured', () => {
    expect(gapExtremes({ gapsMin: [5, null], scheduledSec: 600 })).toBeNull();
    expect(gapExtremes({ gapsMin: [5, null, 6], scheduledSec: 600 })).not.toBeNull();
    expect(gapExtremes({ gapsMin: [], scheduledSec: 600 })).toBeNull();
  });
});

// CIV-1828 (Ryan, 2026-11-27): a destination row reads its live gaps as a range, leaving out gaps under a minute.
describe('live gap range', () => {
  it('starts at the shortest gap of a minute or more', async () => {
    const { liveLineText } = await import('../../../shared/liveWording');
    const ext = gapExtremes({ gapsMin: [0.7, 3, 20, 8], scheduledSec: 300 })!;
    expect(ext.rangeFrom).toBe(3);
    expect(liveLineText({ from: ext.rangeFrom, longest: ext.longest.min, median: 0 })).toBe('3–20 min apart now');
  });
  it('falls back to the longest gap when no other gap is a minute or more', async () => {
    const { liveLineText } = await import('../../../shared/liveWording');
    const ext = gapExtremes({ gapsMin: [0.5, 12], scheduledSec: 300 })!;
    expect(liveLineText({ from: ext.rangeFrom, longest: ext.longest.min, median: 0 })).toBe('12 min apart now');
    expect(liveLineText({ from: null, longest: 0.5, median: 0.5 })).toBe('30 sec apart now');
  });
});
