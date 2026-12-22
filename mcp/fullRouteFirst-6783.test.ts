/**
 * CIV-6783 (Transit-Atlas/Atlas-Internal#2013): the MCP's first bus is the first full-route bus (CIV-4165), read from the rows and
 * borne out by the timetable. Rows and trips from the Dec 2026 schedules; pinned here because the MCP gate's snapshot is older.
 */
import { describe, expect, it } from 'vitest';
import fixture from '../shared/__tests__/fixtures/full-first-6783.json';
import { fullRouteFirstsOf, rowFullFirsts } from '../shared/timetable';
import type { DayType } from '../shared/rules/days';
import * as data from './atlasData';
import type { RouteRows } from './atlasData/routes';
import { directionSpansFor } from './atlasData/cardLines';
import { routeServiceSpan } from './routeSpanTools';
import { routeFullFirsts, routeStartsByDirection } from './tripData';

const DAY_MASK = 7;
function setup(agency: string) {
  const c = fixture.cases.find(x => x.agency === agency)!;
  const index = {
    routes: [[c.routeId, c.route]] as Array<[string, string]>,
    trips: c.trips.map(([visits, start, end]) => [0, -1, DAY_MASK, visits, start, end, null] as [number, number, number, number, number, number, null]),
    tripDirections: c.trips.map(t => t[3]),
  };
  data.useStore({ timetableIndex: async () => index } as never);
  const r = { key: c.route, name: c.route, shortName: c.route, longName: null, mode: 'Bus', rows: c.rows } as unknown as RouteRows;
  return { r, index, day: c.day as DayType, firsts: rowFullFirsts(c.rows) };
}
async function answers(agency: string) {
  const { r, day, firsts } = setup(agency);
  const summary = data.summarize(r);
  const line = await routeServiceSpan(agency, summary, day);
  const full = await routeFullFirsts(agency, summary.routeIds, day, firsts);
  const directions = directionSpansFor(r, undefined, () => null, null, await routeStartsByDirection(agency, summary.routeIds, day), full?.byDirection);
  return { line, directions, service: data.withDirectionFirsts(line, directions, full?.line) };
}

describe('the MCP\'s first bus is the first full-route bus (CIV-6783)', () => {
  it('Decatur 52: 6:15 AM for the line and its direction, not the 33-stop trip at 5:45; the last bus is unchanged', async () => {
    const { line, directions, service } = await answers('decatur');
    expect(line?.first).toBe('6:15 AM');
    expect(service?.first).toBe('6:15 AM');
    expect(directions.map(d => d.first)).toEqual(['6:47 AM', '6:15 AM']);
    const { r, day } = setup('decatur');
    const { fullFirsts, ...before } = data.summarize(r);
    expect(fullFirsts).toEqual(expect.arrayContaining([[1, 375], [0, 407]]));
    expect(line?.last).toBe((await routeServiceSpan('decatur', before, day))?.last);
  });

  it('MBTA 60: a morning of normal trips is never skipped, though its rows say 12:30 PM', async () => {
    const { line } = await answers('mbta');
    expect(line?.first).not.toBe('12:30 PM');
    const { index, firsts, day, r } = setup('mbta');
    expect(fullRouteFirstsOf(index, [String(r.rows[0].routeId)], day, firsts).line).toBeNull();
  });

  it('TTC 154, Sunday: route_frequency and routes_by_hours both give 6:13 AM, not the other direction\'s 21-stop trip at 5:56', async () => {
    const { line, service } = await answers('ttc');
    expect(line?.first).toBe('6:13 AM');
    expect(service?.first).toBe('6:13 AM');
  });

  it('a trip one terminal stop shorter is a normal trip, and a timetable without trip directions gives none', () => {
    const t = (visits: number) => ({ routes: [['r', '1']] as Array<[string, string]>, trips: [[0, -1, 1, visits, 330], [0, -1, 1, 45, 400]] as Array<[number, number, number, number, number]>, tripDirections: [0, 0] });
    const firsts = new Map([[0, 400]]);
    expect(fullRouteFirstsOf(t(44), ['r'], 'Weekday', firsts).line).toBeNull();
    expect(fullRouteFirstsOf(t(43), ['r'], 'Weekday', firsts).line).toBe(400);
    expect(fullRouteFirstsOf({ ...t(43), tripDirections: undefined }, ['r'], 'Weekday', firsts).line).toBeNull();
  });
});
