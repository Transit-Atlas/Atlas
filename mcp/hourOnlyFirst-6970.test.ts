/**
 * CIV-6970 (Transit-Atlas/Atlas-Internal#2169): a direction whose rows give its first bus only by the hour took the timetable's first trip
 * of any length. It is now the first full-route bus, with the short one named. Rows and trips from the Dec 2026 schedules.
 */
import { describe, expect, it } from 'vitest';
import fixture from '../shared/__tests__/fixtures/hour-only-first-6970.json';
import type { DayType } from '../shared/rules/days';
import * as data from './atlasData';
import type { RouteRows } from './atlasData/routes';
import { directionSpansFor } from './atlasData/cardLines';
import { routeServiceSpan } from './routeSpanTools';
import { routeFirstsPastShortTrips, routeStartsByDirection } from './tripData';

/** The route's answer, with any more trips given: [stops, start, end, direction]. */
async function answer(agency: string, more: number[][] = []) {
  const c = fixture.cases.find(x => x.agency === agency)!, day = c.day as DayType, all = [...c.trips, ...more];
  const index = { routes: [[c.routeId, c.route]], trips: all.map(([stops, start, end]) => [0, -1, 7, stops, start, end, null]), tripDirections: all.map(t => t[3]) };
  data.useStore({ timetableIndex: async () => index } as never);
  const r = { key: c.route, name: c.route, shortName: c.route, longName: null, mode: 'Bus', rows: c.rows } as unknown as RouteRows;
  const summary = data.summarize(r, agency), past = await routeFirstsPastShortTrips(agency, summary, day);
  const directions = directionSpansFor(r, undefined, () => null, null, await routeStartsByDirection(agency, summary.routeIds, day), past);
  return { directions, line: data.withDirectionFirsts(await routeServiceSpan(agency, summary, day), directions, past?.line) };
}

describe('a first bus said only by the hour, past a lone short trip', () => {
  it('GO 65 on Saturday: 8:35 AM, with the 7-stop 7:07 named beside it, and no break counted from the short bus', async () => {
    const { directions, line } = await answer('go');
    const north = directions.find(d => d.shorterTripsFirst);
    expect(north).toMatchObject({ first: '8:35 AM', shorterTripsFirst: [{ leaves: '7:07 AM', stops: 7 }], breaks: ['4:10 PM–11:27 PM'] });
    expect(line?.first).toBe('5:05 AM');
  });

  it("CTtransit 532 on weekdays: 6:20 AM, and the line starts at the other direction's 5:42", async () => {
    const { directions, line } = await answer('cttransit');
    expect(directions.map(d => d.first).sort()).toEqual(['5:42 AM', '6:20 AM']);
    expect(line?.first).toBe('5:42 AM');
  });

  it('two short buses before the full-route one can be regular early service: nothing moves', async () => {
    const { directions } = await answer('go', [[7, 440, 460, 0]]);
    expect(directions.map(d => d.first)).toContain('7:07 AM');
    expect(directions.some(d => d.shorterTripsFirst)).toBe(false);
  });
});
