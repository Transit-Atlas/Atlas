import { describe, expect, it } from 'vitest';
import { speedTraversals, summarizeSpeed, type SpeedTraversal } from '../liveSpeed';
import { countedSpells, dropLineEnds, patternLineEnd, redLightSignal, signalsOnRoute, stuckSpells } from '../liveStuck';
import { buildShape } from '../shapeProjection';
import { SPEED_MINIMUMS, STUCK_TIME } from '../rules/live';
import { DEPARTURE_OFFSET_M } from '../stopDelay';
import type { Pattern, Projected } from '../segmentDelay';

// CIV-4075: stuck time on as a trial, every threshold from STUCK_TIME.
const shape = { pts: [[0, 0], [0, 0.04]] as [number, number][], cum: [0, 4000], total: 4000 };
const pattern: Pattern = { id: 'p', directionId: 0, shape: shape as never, stops: [0, 1000, 2000, 3000].map((along, i) => ({ stopId: 'ABCD'[i], along })) };
const still = (along: number, sec: number): Projected[] => [0, sec / 2, sec].map(t => ({ t: 1000 + t, along, perpM: 5 }) as Projected);

describe('stuckSpells (CIV-4075)', () => {
  it(`counts a stand-still of ${STUCK_TIME.minSec} s and not one a second shorter`, () => {
    expect(stuckSpells(still(1500, STUCK_TIME.minSec - 1), pattern, STUCK_TIME)).toEqual([]);
    expect(stuckSpells(still(1500, STUCK_TIME.minSec), pattern, STUCK_TIME)).toMatchObject([{ beforeStopId: 'B', afterStopId: 'C' }]);
  });
  it(`does not count a spell within ${STUCK_TIME.nearStopM} m of a stop: that is time at the stop`, () => {
    expect(stuckSpells(still(1000 + STUCK_TIME.nearStopM, STUCK_TIME.minSec), pattern, STUCK_TIME)).toEqual([]);
    expect(stuckSpells(still(1000 + STUCK_TIME.nearStopM + 1, STUCK_TIME.minSec), pattern, STUCK_TIME)).toHaveLength(1);
  });
  it('leaves out a spell before the first stop or past the last', () => {
    expect(stuckSpells(still(3500, STUCK_TIME.minSec), pattern, STUCK_TIME)).toEqual([]);
  });
});

describe('patternLineEnd (CIV-4074)', () => {
  it("is the pattern's own first and last stop, and no other", () => {
    const isLineEnd = patternLineEnd(pattern);
    expect(['A', 'B', 'C', 'D'].map(isLineEnd)).toEqual([true, false, false, true]);
  });
});

describe('dropLineEnds (CIV-4074/4075)', () => {
  // Stops A to F every 1000 m. 10 m/s, then stuck between B and C (180 s at 1500 m), then between C and D (180 s at 2500 m).
  const long = { pts: [[0, 0], [0, 0.06]] as [number, number][], cum: [0, 6000], total: 6000 };
  const through: Pattern = { id: 'through', directionId: 0, shape: long as never, stops: [0, 1000, 2000, 3000, 4000, 5000].map((along, i) => ({ stopId: 'ABCDEF'[i], along })) };
  // A short turn: the same line, ending at D.
  const shortTurn: Pattern = { ...through, id: 'short', stops: through.stops.slice(0, 4) };
  const path: [number, number][] = [[0, 0], [60, 600], [120, 1200], [180, 1500], [240, 1500], [300, 1500], [360, 1500], [420, 2100],
    [480, 2500], [540, 2500], [600, 2500], [660, 2500], [720, 3300], [780, 3900], [840, 4500], [900, 5100], [960, 5400]];
  const projected = path.map(([t, along]) => ({ t, along, perpM: 5 }) as Projected);
  const st = (from: string, to: string) => ({ fromStopId: from, toStopId: to, directionId: 0, metres: 1000 });
  const built = speedTraversals(projected, through, [st('A', 'B'), st('B', 'E'), st('E', 'F')], '2026-11-18', DEPARTURE_OFFSET_M);

  it("marks the stretches at the run's own first and last stop, keeping each spell until the traversals are settled", () => {
    expect(built.map(t => [t.key, t.lineEnd ?? false])).toEqual([['0|A|B', true], ['0|B|E', false], ['0|E|F', true]]);
    expect(built[1].stuckSec).toBeUndefined();
    expect(built[1].stuckSpells?.map(s => [s.beforeStopId, s.afterStopId, s.end - s.start])).toEqual([['B', 'C', 180], ['C', 'D', 180]]);
  });
  it('leaves out the line-end traversals and counts every spell of the rest', () => {
    const kept = dropLineEnds(built);
    expect(kept.map(t => t.key)).toEqual(['0|B|E']);
    expect(kept[0].stuckSec).toBe(360);
    expect(kept[0]).not.toHaveProperty('stuckSpells');
  });
  it('a stretch that ends a short turn is a line end for that run only; a through run on it still counts', () => {
    const [short] = speedTraversals(projected, shortTurn, [st('C', 'D')], '2026-11-18', DEPARTURE_OFFSET_M);
    const [thru] = speedTraversals(projected, through, [st('C', 'D')], '2026-11-18', DEPARTURE_OFFSET_M);
    expect([short.lineEnd, thru.lineEnd]).toEqual([true, undefined]);
    const kept = dropLineEnds([short, thru]);
    expect(kept).toHaveLength(1);
    expect(kept[0].stuckSec).toBe(180);
    expect(countedSpells([short, thru]).map(x => x.traversal)).toEqual([thru]);
  });
  it('keeps the counted seconds at a red light apart, still in stuckSec (CIV-4074)', () => {
    const mid = built[1];
    const tagged = { ...mid, stuckSpells: mid.stuckSpells!.map((s, i) => (i === 0 ? { ...s, signal: 'King St & Bathurst St' } : s)) };
    expect(dropLineEnds([tagged])[0]).toMatchObject({ stuckSec: 360, redLightSec: 180 });
    expect(dropLineEnds([mid])[0].redLightSec).toBe(0);
  });
  it('passes traversals without stuck time through unchanged, unless at a line end', () => {
    const plain: SpeedTraversal = { key: 'k', departT: 0, sec: 60, date: '2026-11-18' };
    expect(dropLineEnds([plain, { ...plain, lineEnd: true }])).toEqual([plain]);
  });
});

describe('stuck summary (CIV-4075)', () => {
  it('leaves weekends out by default', () => {
    // 2026-11-16..20 and 23..24 are weekdays; 2026-11-21 is a Saturday. Hour 17 is the PM peak.
    const hourOf = (t: number) => Math.floor(t / 3600) % 24;
    const days = ['16', '17', '18', '19', '20', '23', '24'].map(d => `2026-11-${d}`);
    const perDay = Math.ceil(SPEED_MINIMUMS.trips / days.length);
    const mk = (date: string, stuckSec: number, i: number): SpeedTraversal => ({ key: '0|A|D', departT: 17 * 3600 + i, sec: 300, date, stuckSec });
    const weekday = days.flatMap(d => Array.from({ length: perDay }, (_, i) => mk(d, 0, i)));
    const weekend = Array.from({ length: SPEED_MINIMUMS.tripsPerSlot }, (_, i) => mk('2026-11-21', 600, i));
    expect(STUCK_TIME.weekends).toBe(false);
    const [s] = summarizeSpeed([{ fromStopId: 'A', toStopId: 'D', directionId: 0, metres: 3000 }], [...weekday, ...weekend], hourOf);
    expect(s.stuck?.pmPeak).toEqual({ minPerTrip: 0, share: 0, trips: weekday.length });
  });
});

describe('the red-light tag (CIV-4173)', () => {
  const { beforeSignalM, stopPastSignalM, signalOnRouteM } = STUCK_TIME.redLight;
  const at = (along: number) => [{ name: 'Light', along }];
  it(`tags a spot 0 to ${beforeSignalM} m before a signal whose next stop is 0 to ${stopPastSignalM} m past it`, () => {
    expect(redLightSignal(1000, 1000 + beforeSignalM, at(1000 + beforeSignalM))?.name).toBe('Light');
    expect(redLightSignal(1000, 1000 + beforeSignalM + 1, at(1000 + beforeSignalM + 1))).toBeNull();
    expect(redLightSignal(1000, 1050, at(1000))?.name).toBe('Light');
    expect(redLightSignal(1000, 1050, at(999))).toBeNull();
  });
  it(`leaves a spot untagged when the stop is ${stopPastSignalM + 1} m past the signal`, () => {
    expect(redLightSignal(1000, 1050 + stopPastSignalM, at(1050))?.name).toBe('Light');
    expect(redLightSignal(1000, 1050 + stopPastSignalM + 1, at(1050))).toBeNull();
  });
  it(`ignores a signal ${signalOnRouteM + 1} m off the line`, () => {
    // A real 2 km line north along longitude -79.4 (buildShape measures it in metres).
    const line = buildShape([[-79.4, 43.64], [-79.4, 43.658]]);
    const lonPerM = 1 / (111_320 * Math.cos((43.65 * Math.PI) / 180));
    const sig = (name: string, offM: number) => ({ name, lat: 43.65, lon: -79.4 + offM * lonPerM });
    const found = signalsOnRoute(line, [sig('on', signalOnRouteM - 1), sig('off', signalOnRouteM + 1)]);
    expect(found.map(s => s.name)).toEqual(['on']);
  });

  // Stuck 180 s at 1920 m, between B (1000) and C (2000); a signal 40 m ahead of it at 1960, C 40 m past the signal.
  // The stretch B to C touches neither end of the run's pattern (A to D), so it counts.
  const path: [number, number][] = [[0, 0], [60, 600], [120, 1200], [180, 1920], [240, 1920], [300, 1920], [360, 1920], [420, 2500], [480, 3300]];
  const projected = path.map(([t, along]) => ({ t, along, perpM: 5 }) as Projected);
  const stretch = { fromStopId: 'B', toStopId: 'C', directionId: 0, metres: 1000 };
  // The test shape runs north from (0, 0) and measures 4000 m to latitude 0.04.
  const signals = [{ name: 'Light at C', lat: (1960 / 4000) * 0.04, lon: 0 }];
  const build = (sigs: typeof signals | null) => speedTraversals(projected, pattern, [stretch], '2026-11-18', DEPARTURE_OFFSET_M, STUCK_TIME, sigs);
  it('tags the spot and keeps it in the count', () => {
    const tagged = build(signals), plain = build(null);
    expect(countedSpells(tagged).map(x => x.spell.signal)).toEqual(['Light at C']);
    expect(dropLineEnds(tagged)[0].stuckSec).toBe(180);
    expect(dropLineEnds(tagged)[0].stuckSec).toBe(dropLineEnds(plain)[0].stuckSec);
  });
  it('gives no tags to an agency without a signal file', () => {
    expect(countedSpells(build(null)).map(x => x.spell.signal)).toEqual([undefined]);
  });
  it('drops line-end spots from the spots list as from the count', () => {
    expect(countedSpells(build(signals).map(t => ({ ...t, lineEnd: true as const })))).toEqual([]);
  });
});
