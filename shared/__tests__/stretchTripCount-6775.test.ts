import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { stretchTripCount } from '../stretchTripCount';

const STOPS = ['a', 'b', 'c', 'x'];
/** A sign's pattern: its counts at a, b and c in the AM peak and midday. The map's stop is b; x is off the stretch. */
const pattern = (headsign: string, am: number[], midday: number[], main = false) => ({
  headsign, directionId: 0, day: 'Weekday', ...(main ? { stretchRole: 'main' } : { stretchRole: 'variant' }), stopOrder: STOPS, trunkStopMask: '1*3,0',
  stretchMeta: { main: { stops: 3, refStop: 'b', trips: 9 } },
  stopOwnDepartures: Object.fromEntries(STOPS.map((stop, i) => [stop, { amPeak: am[i] ?? 40, midday: midday[i] ?? 40 }])),
}) as unknown as ShapeProperties;

describe('how many buses a shared stretch has in a period (CIV-6775; Strategy, 2026-12-23)', () => {
  it('is the count at the map\'s stop where every bus of the day leaves from it, whatever another stop\'s period holds', () => {
    expect(stretchTripCount([pattern('A', [2, 2, 1], [5, 5, 6], true), pattern('B', [1, 1, 1], [2, 2, 2])], 'amPeak', 3)).toBe(3);
  });
  it('is the count the fuller stops agree on where the map\'s stop misses buses (Lincoln 52, weekday AM peak: 2 there, 3 at the rest)', () => {
    expect(stretchTripCount([pattern('A', [2, 2, 2], [8, 6, 8], true), pattern('B', [1, 0, 1], [3, 3, 3])], 'amPeak', 2)).toBe(3);
  });
  it('can\'t be told where the fuller stops differ, or say fewer than the map\'s stop', () => {
    expect(stretchTripCount([pattern('A', [3, 2, 4], [8, 6, 7], true)], 'amPeak', 2)).toBeNull();
    expect(stretchTripCount([pattern('A', [1, 1, 1], [8, 6, 8], true)], 'amPeak', 2)).toBeNull();
  });
  it('leaves out buses that only arrive at a stop, so it can\'t be told where the map\'s stop counts them (BC Ferries, Village Bay)', () => {
    const arrives = { ...pattern('B', [1, 1, 1], [2, 2, 2]), arriveOnlyStops: ['a', 'b', 'c'] } as ShapeProperties;
    expect(stretchTripCount([pattern('A', [2, 2, 2], [5, 5, 5], true), arrives], 'amPeak', 3)).toBeNull();
  });
  it('can\'t be told without counts', () => {
    expect(stretchTripCount([{ ...pattern('A', [2, 2, 2], [8, 8, 8], true), stopOwnDepartures: undefined }], 'amPeak', 2)).toBeNull();
  });
  it('counts a sign once, however many patterns carry it', () => {
    const a = pattern('A', [3, 2, 3], [6, 5, 6], true);
    expect(stretchTripCount([a, { ...a, stretchRole: 'variant' } as ShapeProperties], 'amPeak', 2)).toBe(3);
  });
});
