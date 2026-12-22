// CIV-6744: Fayetteville NC (fast-nc), release-mxxwrg8t, Dec 21 2026. Its timetable is "every N minutes", so one trip stands
// for a day of departures, and six lines run only in the holiday week. The gate read an unchanged file as 123 -> 9 weekday
// departures and refused every publish.
import { describe, expect, it } from 'vitest';
import { evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';
import type { DayTrips, LineService } from '../ordinaryService.js';

/** Each line of the live file: trips in the week read, trips in its ordinary weeks, departures drawn. */
const FAST_NC: Record<string, [now: DayTrips, ordinary: DayTrips, drawn: DayTrips]> = {
  'TL-1': [[1, 1, 1], [1, 1, 1], [16, 12, 11]], 'TL-2': [[1, 1, 0], [1, 1, 0], [15, 11, 0]], 'TL-3': [[1, 1, 1], [1, 1, 1], [16, 15, 13]],
  'TL-4': [[1, 1, 1], [0, 0, 0], [20, 15, 14]], 'TL-5': [[1, 0, 0], [1, 0, 0], [11, 0, 0]], 'TL-6': [[1, 1, 1], [1, 1, 1], [17, 14, 13]],
  'TL-7': [[1, 1, 0], [1, 1, 0], [22, 18, 0]], 'TL-11': [[1, 0, 0], [0, 0, 0], [19, 0, 0]], 'TL-12': [[1, 1, 1], [0, 0, 0], [19, 15, 12]],
  'TL-13': [[1, 0, 0], [0, 0, 0], [21, 0, 0]], 'TL-15': [[1, 1, 1], [0, 0, 0], [19, 16, 13]], 'TL-17': [[1, 1, 0], [1, 1, 0], [14, 13, 0]],
  'TL-18': [[1, 1, 1], [0, 0, 0], [16, 16, 16]], 'TL-19': [[0, 1, 1], [0, 1, 1], [0, 16, 13]], 'TL-21': [[0, 1, 1], [0, 1, 1], [0, 12, 10]],
  'TL-33': [[1, 1, 1], [1, 1, 1], [17, 15, 13]], 'TL-34': [[1, 1, 1], [1, 1, 1], [23, 20, 18]], 'TL-37': [[1, 1, 0], [0, 1, 0], [20, 17, 0]],
  'TL-38': [[1, 1, 0], [0, 1, 0], [17, 16, 0]], 'TL-39': [[1, 1, 0], [0, 1, 0], [25, 19, 0]],
};
type Lines = typeof FAST_NC;
const summary = (lines: Lines, extra: Partial<ArtifactSummary> = {}): ArtifactSummary => {
  const all = Object.entries(lines);
  const sum = (i: 0 | 1 | 2) => all.reduce((n, [, l]) => n + l[2][i], 0);
  const drawn = (i: 0 | 1 | 2) => all.filter(([, l]) => l[2][i] > 0);
  return {
    counts: { stops: 400, stopPoints: 400, routes: all.length, lines: all.length, departures: { Weekday: sum(0), Saturday: sum(1), Sunday: sum(2) } },
    modes: ['Bus'], contentHash: JSON.stringify(lines), routeSignatures: all.map(([l]) => `${l}|0,0|1,1`),
    lineRouteIds: Object.fromEntries(all.map(([l]) => [l, [l]])), lineTrips: Object.fromEntries(all.map(([l, v]) => [l, v[2]])),
    weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
    filterHeadways: Object.fromEntries(drawn(0).map(([l, v]) => [`Weekday|all|${l}`, 1000 / v[2][0]])),
    dayFeatures: { Weekday: drawn(0).length, Saturday: drawn(1).length, Sunday: drawn(2).length },
    ordinaryService: Object.fromEntries(all.map(([l, v]): [string, LineService] => [l, { now: v[0], ordinary: v[1] }])),
    unusualWeek: 'holiday', builtFeed: '962d85ad1d8aee1b', ...extra,
  } as ArtifactSummary;
};
const reds = (live: ArtifactSummary, next: ArtifactSummary) => evaluateAgency({ slug: 'fast-nc', live, next, allowMissingLive: false }, [], '20261221').filter(f => f.level === 'red');

describe('the ordinary-drop hold counts both sides alike (CIV-6744)', () => {
  it('passes Fayetteville\'s file against itself', () => {
    expect(reds(summary(FAST_NC), summary(FAST_NC))).toEqual([]);
  });

  it('counts trips, not departures, where live\'s file has no ordinary week to go by', () => {
    const ended = Object.fromEntries(Object.entries(FAST_NC).map(([l, v]) => [l, [v[0], [0, 0, 0], v[2]]])) as Lines;
    const january = Object.fromEntries(Object.entries(FAST_NC).map(([l, v]) => [l, [v[0], v[0], v[2]]])) as Lines;
    expect(reds(summary(ended), summary(january, { builtFeed: 'january' }))).toEqual([]);
  });

  it('still holds a new file that cuts the ordinary weeks a holiday map hides', () => {
    // Live is a holiday map with 1 trip a line; its own ordinary weeks have 4, and the new file keeps 1.
    const live = Object.fromEntries(Object.entries(FAST_NC).map(([l, v]) => [l, [v[0], v[0].map(n => n * 4), v[2]]])) as Lines;
    const cut = Object.fromEntries(Object.entries(FAST_NC).map(([l, v]) => [l, [v[0], v[0], v[2]]])) as Lines;
    const held = reds(summary(live), summary(cut, { builtFeed: 'january' }));
    expect(held.map(f => f.flag)).toContain('ordinary-drop');
    expect(held.find(f => f.flag === 'ordinary-drop')!.message).toContain('Weekday 72 -> 18');
  });
});
