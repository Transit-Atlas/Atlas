// CIV-7591, CIV-7949: Niagara's cleanup takes every short trip off the 209, and those are the ones that leave 3071, so the build sees only the buses that end there.
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { leavingWhereOthersEnd, ownBusesLeave, rowLeavingFrom } from '../stopLeavingValues';

/** Weekday 7-11 PM at one stop: the build counts 4 buses every 60 that all end there. */
const row = (agencySlug: string, stopId: string) => ({
  agencySlug, routeId: '209', day: 'Weekday', stopPeriodHeadways: { [stopId]: { evening: 60 } }, stopOwnDepartures: { [stopId]: { evening: 4 } },
  stopLeavingValues: { [stopId]: { trips: { evening: 0 }, edges: { evening: [0, 0, 0] } } },
}) as unknown as ShapeProperties;

describe('a stop whose own buses the build leaves out', () => {
  it('keeps the figure it has today, by name', () => {
    const p = row('niagara', '3071');
    expect(rowLeavingFrom(p, ['3071'], 'evening')).toBe(p);
    expect(leavingWhereOthersEnd(p, 'evening', '3071')).toBeUndefined();
    expect(ownBusesLeave(p, 'evening', '3071')).toBe(false);
  });
  it('and no other stop does', () => {
    for (const [slug, stop] of [['niagara', '3072'], ['x', '3071']] as const) {
      const read = rowLeavingFrom(row(slug, stop), [stop], 'evening');
      expect(read.stopPeriodHeadways?.[stop]?.evening).toBeUndefined();
      expect(leavingWhereOthersEnd(row(slug, stop), 'evening', stop)).toBe(0);
    }
  });
});
