import { describe, expect, it } from 'vitest';
import { agencyStretches, findCombinedStretches, stretchFeatures } from '../combinedStretches';
import { AGENCY_ARTIFACT_SUFFIXES, agencyUploadList } from '../runArtifacts';
import { STRETCHES_SUFFIX, agencyStretchesKey } from '../../shared/rules/paths';
import { DAY_BIT, type Timetable } from '../../shared/timetable';

// CIV-1092: shared stretches read with the MCP's combined_frequency reading (CIV-5146: only same-minute trips are one).

const WD = DAY_BIT.Weekday;
/** A trip on `route` along `places`, leaving the first at `start`, two minutes a stop. */
const trip = (route: number, places: number[], start: number, mask = WD): Timetable['trips'][number] =>
  [route, -1, mask, places.flatMap((p, i) => [p, start + 2 * i, start + 2 * i])];
const timetable = (trips: Timetable['trips'], routes = 3): Timetable => ({
  v: 1, referenceDate: '2026-12-14', days: { Weekday: 'Monday', Saturday: 'Saturday', Sunday: 'Sunday' },
  places: ['A', 'B', 'C', 'D', 'E', 'F'], routes: Array.from({ length: routes }, (_, i) => [`r${i}`, `${i + 1}`]), headsigns: [], trips,
});
const every = (route: number, places: number[], first: number, gap: number, n: number) => Array.from({ length: n }, (_, i) => trip(route, places, first + i * gap));
const MIDDAY = 9 * 60;

describe('findCombinedStretches (CIV-1092)', () => {
  it('two routes every 20 that alternate evenly read every 10 on their shared stops, each alone every 20', () => {
    const [s] = findCombinedStretches(timetable([...every(0, [0, 1, 2, 3], MIDDAY, 20, 18), ...every(1, [5, 1, 2, 3, 4], MIDDAY + 10, 20, 18)]), 'Weekday');
    expect(s.places).toEqual(['B', 'C', 'D']);
    expect(s.routes).toEqual(['1', '2']);
    expect(s.periods.midday.wait).toBe(10);
    expect(s.routePeriods['1'].midday.wait).toBe(20);
  });

  it('two routes a minute apart are two departures (CIV-5146); in the same minute they are one', () => {
    const apart = findCombinedStretches(timetable([...every(0, [0, 1, 2], MIDDAY, 20, 18), ...every(1, [0, 1, 2], MIDDAY + 1, 20, 18)]), 'Weekday')[0];
    expect(apart.periods.midday.departures).toBe(36);
    const together = findCombinedStretches(timetable([...every(0, [0, 1, 2], MIDDAY, 20, 18), ...every(1, [0, 1, 2], MIDDAY, 20, 18)]), 'Weekday')[0];
    expect(together.periods.midday.departures).toBe(18);
    expect(together.periods.midday.wait).toBe(20);
  });

  it('two routes every 20 running three minutes apart never read every 10: the longest wait is drawn', () => {
    const [s] = findCombinedStretches(timetable([...every(0, [0, 1, 2], MIDDAY, 20, 18), ...every(1, [0, 1, 2], MIDDAY + 3, 20, 18)]), 'Weekday');
    expect(s.periods.midday.uneven).toBe(true);
    expect(s.periods.midday.wait).toBe(17);
  });

  it('a trip that skips one of the stretch stops is no departure there (an express)', () => {
    const local = every(0, [0, 1, 2, 3], MIDDAY, 20, 18), other = every(1, [0, 1, 2, 3], MIDDAY + 10, 20, 18);
    const express = every(2, [0, 2, 3], MIDDAY + 5, 20, 18);
    const [s] = findCombinedStretches(timetable([...local, ...other, ...express]), 'Weekday');
    expect(s.periods.midday.departures).toBe(36);
  });

  it('never reads worse than its best route alone', () => {
    // Route 1 every 10; route 2 every 60 a minute after it: the merged list's longest gap stays 9-10, never above 10.
    const [s] = findCombinedStretches(timetable([...every(0, [0, 1, 2], MIDDAY, 10, 36), ...every(1, [0, 1, 2], MIDDAY + 1, 60, 6)]), 'Weekday');
    expect(s.periods.midday.wait).toBeLessThanOrEqual(s.routePeriods['1'].midday.wait!);
  });

  it('routes that cross at one or two stops, or share stops in opposite directions, make no stretch', () => {
    expect(findCombinedStretches(timetable([...every(0, [0, 1, 2], MIDDAY, 20, 18), ...every(1, [5, 1, 2, 4], MIDDAY, 20, 18)]), 'Weekday')).toHaveLength(0);
    expect(findCombinedStretches(timetable([...every(0, [0, 1, 2, 3], MIDDAY, 20, 18), ...every(1, [3, 2, 1, 0], MIDDAY, 20, 18)]), 'Weekday')).toHaveLength(0);
  });

  it('reads only the day type asked for', () => {
    const t = timetable([...every(0, [0, 1, 2], MIDDAY, 20, 18), ...every(1, [0, 1, 2], MIDDAY + 10, 20, 18).map(x => [x[0], x[1], DAY_BIT.Saturday, x[3]] as Timetable['trips'][number])]);
    expect(findCombinedStretches(t, 'Weekday')).toHaveLength(0);
  });
});

describe('stretchFeatures', () => {
  it('draws a stretch along a route line that stops at every stretch stop, and leaves out one no line covers', () => {
    const [s] = findCombinedStretches(timetable([...every(0, [0, 1, 2, 3], MIDDAY, 20, 18), ...every(1, [0, 1, 2, 3], MIDDAY + 10, 20, 18)]), 'Weekday');
    const line = { geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0], [2, 0], [3, 0]] }, properties: { routeId: 'r0', day: 'Weekday', stopOrder: ['A', 'B', 'C', 'D'], stopPositions: [0, 1 / 3, 2 / 3, 1] } };
    const [f] = stretchFeatures([s], [line], 'Weekday', id => id);
    expect(f.geometry.coordinates[0]).toEqual([0, 0]);
    expect(f.properties.waits).toMatchObject({ midday: 10 });
    expect(stretchFeatures([s], [{ ...line, properties: { ...line.properties, stopOrder: ['A', 'X', 'Y', 'Z'] } }], 'Weekday', id => id)).toHaveLength(0);
  });
});

describe('the stretches file an agency publishes (CIV-1092)', () => {
  const t = timetable([...every(0, [0, 1, 2, 3], MIDDAY, 20, 18), ...every(1, [0, 1, 2, 3], MIDDAY + 10, 20, 18)]);
  const line = { geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0], [2, 0], [3, 0]] }, properties: { routeId: 'r0', day: 'Weekday', stopOrder: ['A', 'B', 'C', 'D'], stopPositions: [0, 1 / 3, 2 / 3, 1] } };

  it('is one FeatureCollection of the agency\'s stretch lines, each marked with its day type', () => {
    const file = agencyStretches(t, [line]);
    expect(file.type).toBe('FeatureCollection');
    expect(file.features.length).toBeGreaterThan(0);
    expect(file.features.every(f => f.properties.day === 'Weekday' && f.properties.isCorridor === true)).toBe(true);
  });

  it('is written for the agency under the new key, never the retired corridors key', () => {
    expect(agencyStretchesKey('ttc')).toBe('atlas/ttc-stretches.json');
    expect(AGENCY_ARTIFACT_SUFFIXES).toContain(STRETCHES_SUFFIX);
    const files = Object.fromEntries(AGENCY_ARTIFACT_SUFFIXES.map(suffix => [suffix, `body${suffix}`])) as Parameters<typeof agencyUploadList>[1];
    const list = Object.fromEntries(agencyUploadList('ttc', files, null, {}));
    expect(list['atlas/ttc-stretches.json']).toBe('body-stretches');
    expect(list['atlas/ttc-corridors.json']).toBe('body-corridors');
  });
});
