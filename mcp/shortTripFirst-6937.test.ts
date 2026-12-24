/**
 * CIV-6937 (Transit-Atlas/Atlas-Internal#2153): a line's first bus is never a short trip earlier than every direction's own first; the
 * shorter bus is named beside it, as Decatur 52's are (CIV-6783). Rows and trips from the Dec 2026 schedules.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fixture from '../shared/__tests__/fixtures/short-first-6937.json';
import type { DayType } from '../shared/rules/days';
import * as data from './atlasData';
import { startsAfter, type RouteRows } from './atlasData/routes';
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
  const summary = data.summarize(r, agency), line = await routeServiceSpan(agency, summary, day);
  const past = await routeFirstsPastShortTrips(agency, summary, day);
  const directions = directionSpansFor(r, undefined, () => null, null, await routeStartsByDirection(agency, summary.routeIds, day), past);
  return { summary, past, line, directions, service: data.withDirectionFirsts(line, directions, past?.line) };
}

describe("a line's first bus past its short trips", () => {
  it('Hamilton 26: 5:22 AM, the first full-route bus, with the 10-stop 5:09 named beside it', async () => {
    const { line, service, directions } = await answer('hamilton');
    expect(line).toMatchObject({ first: '5:22 AM', shorterTripsFirst: [{ leaves: '5:09 AM', stops: 10 }] });
    expect(service?.first).toBe('5:22 AM');
    expect(directions.map(d => d.first).sort()).toEqual(['5:22 AM', '5:30 AM']);
    expect(directions.flatMap(d => d.shorterTripsFirst ?? [])).toContainEqual({ leaves: '5:09 AM', stops: 10 });
  });

  it.each([['omahametro', '5:36 AM', 'its earlier buses run every stop'], ['beeline', '7:05 AM', 'the later bus is a short trip too']])('%s keeps %s: %s', async (agency, first) => {
    const { summary, past, line } = await answer(agency);
    expect(summary.laterFirsts).toBeDefined();
    expect(past?.line ?? null).toBeNull(); // CIV-6956 moves one Bee-Line 1 direction past its own short trip; the line stays
    expect(line?.first).toBe(first);
    expect(line).not.toHaveProperty('shorterTripsFirst');
  });
});

describe("route_frequency's Overnight words", () => {
  it('count a shorter bus before the first full-route bus (Fresno 26 read "no service" before 6 AM beside its 5:55 trip)', () => {
    const src = readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8');
    expect(src).toMatch(/const firstOfAny = .*fullFirsts\?\.shortBefore/);
    expect(src).toContain('routePeriods(r, { serviceFirst: firstOfAny,');
  });
});

describe("route_standards' startsAfterSpanOpens", () => {
  it('is not said of a route whose shorter bus already runs when the span opens (TTC 86)', () => {
    const span = { shorterTripsFirst: [{ leaves: '4:57 AM', stops: 17 }] };
    expect(startsAfter(span, 308, 300)).toBe(false);
    expect(startsAfter(span, 308, 270)).toBe(true);
    expect(startsAfter(null, 308, 300)).toBe(true);
    expect(startsAfter(null, null, 300)).toBe(false);
  });
});
