import { describe, expect, it } from 'vitest';
import { MAP_STEP_LIMITS, STUDIO_MAP_MEASURES, mapStep, speedSegments } from '../routeMapModel';
import { SPEED_MAP_STEPS_KMH_PENDING, STUCK_MAP_STEPS_MIN_PENDING, STUCK_VIEW_SHOWN } from '../../../../../shared/rules/live';
import { rankRouteStretches } from '../../../../../shared/liveSpeedRank';
import type { SpeedFile } from '../../../../../shared/liveSpeed';

const stretch = (from: string, directionId: number, kmh: number | null, extra: Partial<SpeedFile['stretches'][number]> = {}): SpeedFile['stretches'][number] => ({
  directionId, fromStopId: from, toStopId: `${from}2`, fromName: 'Main St', toName: 'Second Ave', metres: 600, weekdays: 8, totalTrips: 80,
  kmh: { amPeak: kmh, midday: kmh, pmPeak: kmh, evening: kmh }, trips: { amPeak: 20, midday: 20, pmPeak: 20, evening: 20 },
  coordinates: [[0, 0], [0.01, 0.01]], ...extra,
} as SpeedFile['stretches'][number]);
const file = (stretches: SpeedFile['stretches']): SpeedFile =>
  ({ schema: 1, agency: 'sta', route: '4', generatedAt: 'x', timeZone: 'America/Los_Angeles', dates: [], directionLabels: { 0: 'North', 1: 'South' }, stretches });

// CIV-4234: a stretch at a line end draws grey, so these fixtures put each stretch between undrawn ones (no coordinates).
const betweenEnds = (list: SpeedFile['stretches']): SpeedFile['stretches'] => [...list, ...list.flatMap(x => [
  stretch(`in-${x.fromStopId}`, x.directionId, 1, { toStopId: x.fromStopId, coordinates: [] }),
  stretch(x.toStopId, x.directionId, 1, { toStopId: `out-${x.toStopId}`, coordinates: [] }),
])];

describe("Studio's Speed map (CIV-4074)", () => {
  it('is a Studio measure whose steps come from the one pending set of km/h limits', () => {
    expect(STUDIO_MAP_MEASURES.map(([k]) => k)).toContain('speed');
    expect(MAP_STEP_LIMITS.speed).toEqual([SPEED_MAP_STEPS_KMH_PENDING.red, SPEED_MAP_STEPS_KMH_PENDING.amber]);
  });

  it('greys out a stretch at a line end on the Speed map, by the slowest list\'s rule (CIV-4234)', () => {
    // One direction A>B>C>D: A and D are the line ends, so A>B and C>D show the no-figure colour at any speed.
    const s3 = [stretch('A', 0, 3, { toStopId: 'B' }), stretch('B', 0, 3, { toStopId: 'C' }), stretch('C', 0, 3, { toStopId: 'D' })];
    const segs = speedSegments(file(s3), 0, 'midday');
    expect(segs.map(x => [x.fromStopId, x.value, x.step])).toEqual([['A', null, null], ['B', 3, mapStep('speed', 3)], ['C', null, null]]);
    // Stuck keeps its figures: Ryan's pick covered the Speed map.
    expect(speedSegments(file(s3), 0, 'midday', 'stuck').map(x => x.fromStopId)).toEqual(['A', 'B', 'C']);
  });

  it('colours slower stretches worse', () => {
    const { red, amber } = SPEED_MAP_STEPS_KMH_PENDING;
    expect(mapStep('speed', red - 1)).toBe(2);
    expect(mapStep('speed', red)).toBe(1);
    expect(mapStep('speed', amber)).toBe(0);
    expect(mapStep('speed', null)).toBeNull();
    // Other measures still count up.
    expect(mapStep('late', 0.5)).toBe(2);
  });

  it("draws one direction's stretches with their own lines; one with no figure has no step (dashed)", () => {
    const f = file(betweenEnds([stretch('a', 0, 8), stretch('b', 0, null, { notMeasured: 'trips' }), stretch('c', 1, 30), stretch('d', 0, 12, { coordinates: [] })]));
    const segs = speedSegments(f, 0, 'midday');
    expect(segs.map(s => [s.fromStopId, s.value, s.step])).toEqual([['a', 8, 2], ['b', null, null]]);
    expect(segs[0].coordinates).toEqual([[0, 0], [0.01, 0.01]]);
    expect(segs[0].label).toContain('Main St');
  });

  it('a slot with too few trips has no figure in that part of the day only', () => {
    const s = stretch('a', 0, 20);
    const f = file(betweenEnds([{ ...s, kmh: { ...s.kmh, evening: null } }]));
    expect(speedSegments(f, 0, 'evening')[0].step).toBeNull();
    expect(speedSegments(f, 0, 'midday')[0].value).toBe(20);
  });

  it("CIV-4074 Stuck: each stretch by minutes stood still per trip, more is worse, from the one pending set of limits", () => {
    const { amber, red } = STUCK_MAP_STEPS_MIN_PENDING;
    // Held until the stuck rule is picked (STUCK_VIEW_SHOWN): listed in the Views menu only when the switch is on.
    expect(STUDIO_MAP_MEASURES.some(([k]) => k === 'stuck')).toBe(STUCK_VIEW_SHOWN);
    expect(MAP_STEP_LIMITS.stuck).toEqual([amber, red]);
    const slot = (minPerTrip: number) => ({ minPerTrip, share: 0.4, trips: 20 });
    const stuck = (m: number | null) => ({ amPeak: null, midday: m == null ? null : slot(m), pmPeak: null, evening: null });
    const f = file([stretch('a', 0, 8, { stuck: stuck(red) }), stretch('b', 0, 20, { stuck: stuck(0) }), stretch('c', 0, 15)]);
    expect(speedSegments(f, 0, 'midday', 'stuck').map(s => [s.fromStopId, s.value, s.step])).toEqual([['a', red, 2], ['b', 0, 0], ['c', null, null]]);
  });

  it("CIV-4074 slowest stretches: the MCP's ranking, slowest first, carrying the stuck time of the same part of the day", () => {
    const slot = { minPerTrip: 1.5, share: 0.3, trips: 20 };
    const ranked = [stretch('a', 0, 18), stretch('b', 1, 7, { stuck: { amPeak: null, midday: slot, pmPeak: null, evening: null } }), stretch('c', 0, 11)];
    // CIV-4234: a line end's stretches are left out, so each ranked one sits between a stretch in and a stretch out.
    const ends = ranked.flatMap(s => [stretch(`in-${s.fromStopId}`, s.directionId, 1, { toStopId: s.fromStopId }), stretch(s.toStopId, s.directionId, 1, { toStopId: `out-${s.toStopId}` })]);
    const f = file([...ranked, ...ends]);
    const rows = rankRouteStretches(f.stretches, 'midday').slowest;
    expect(rows.map(r => r.fromStopId)).toEqual(['b', 'c', 'a']);
    expect(rows[0].stuck).toEqual({ minPerTrip: 1.5, share: 0.3 });
    expect(rows[1].stuck).toBeUndefined();
  });
});
