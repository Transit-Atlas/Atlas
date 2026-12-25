/**
 * CIV-6956 (Transit-Atlas/Atlas-Internal#2162): a branch with no full-route bus is read from every trip, so its direction's first was a
 * lone short trip. It is now the first full-route bus, with the short one named. Rows and trips from the Dec 2026 schedules.
 */
import { describe, expect, it } from 'vitest';
import fixture from '../shared/__tests__/fixtures/branch-first-6956.json';
import type { DayType } from '../shared/rules/days';
import * as data from './atlasData';
import type { RouteRows } from './atlasData/routes';
import { directionSpansFor } from './atlasData/cardLines';
import { routeServiceSpan } from './routeSpanTools';
import { routeFirstsPastShortTrips, routeStartsByDirection } from './tripData';

async function answer(agency: string) {
  const c = fixture.cases.find(x => x.agency === agency)!, day = c.day as DayType;
  const index = {
    routes: [[c.routeId, c.route]], trips: c.trips.map(([stops, start, end]) => [0, -1, 7, stops, start, end, null]), tripDirections: c.trips.map(t => t[3]), shortTurns: c.trips.map((_, i) => i),
  };
  data.useStore({ timetableIndex: async () => index } as never);
  const r = { key: c.route, name: c.route, shortName: c.route, longName: null, mode: 'Bus', rows: c.rows } as unknown as RouteRows;
  const summary = data.summarize(r, agency), past = await routeFirstsPastShortTrips(agency, summary, day);
  const directions = directionSpansFor(r, undefined, () => null, null, await routeStartsByDirection(agency, summary.routeIds, day), past);
  return { summary, past, directions, line: data.withDirectionFirsts(await routeServiceSpan(agency, summary, day), directions, past?.line) };
}

describe("a direction's first bus past a branch's lone short trip", () => {
  it('London 1 on Sunday: 8:35 AM, with the 7-stop 8:12 named beside it, and the line starts at the other direction\'s 8:16', async () => {
    const { directions, line } = await answer('london');
    expect(directions.find(d => d.first === '8:35 AM')?.shorterTripsFirst).toEqual([{ leaves: '8:12 AM', stops: 7 }]);
    expect(directions.map(d => d.first).sort()).toEqual(['8:16 AM', '8:35 AM']);
    expect(line?.first).toBe('8:16 AM');
  });

  it('CTA 53A on Sunday keeps 5:42 AM: nine short trips before the 9:00 are its regular early service', async () => {
    const { summary, past, directions } = await answer('cta');
    expect(summary.rowFirsts?.directions).toHaveLength(2);
    expect(past?.moved).toBeUndefined();
    expect(directions.map(d => d.first)).toContain('5:42 AM');
  });
});
