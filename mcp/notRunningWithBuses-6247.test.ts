/**
 * CIV-6247: Live's card and route_now share one line for a route with no trip under way. At 5:34 AM TTC 86 read "Not running right
 * now." with its morning's first buses out: route_now leaves the line out with a vehicle of the route in its reading, and before
 * 6 AM reads the new day's rows too (shared/liveScheduledHeadway.ts notRunningLine, tested there).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { LIVE_STALE_SEC } from '../shared/rules/live';
import { routeHasVehicleOut } from './liveNowTools';

it("a fresh reading with the route's own vehicle in it means it runs; another route's, or an old reading, doesn't", () => {
  const now = 1_800_000_000, reading = { capturedAt: now - 20, vehicles: [{ r: '86', t: now - 30 }, { r: '504', t: null }, { r: '505', t: 0 }, { r: '12', t: now - LIVE_STALE_SEC - 1 }] };
  const out = (route: string, stale = false) => routeHasVehicleOut(reading, new Set([route]), stale, now);
  expect(out('86')).toBe(true);
  expect(out('504')).toBe(true);
  expect(out('505')).toBe(true); // a feed's 0 is no time, not 1970
  expect(out('7')).toBe(false);
  expect(out('86', true)).toBe(false);
  // CIV-8167: one that stopped reporting over three minutes ago isn't out now.
  expect(out('12')).toBe(false);
  expect(routeHasVehicleOut(undefined, new Set(['86']), false, now)).toBe(false);
});

it('route_now asks both before it says a route is not running', () => {
  const src = readFileSync(join(import.meta.dirname, 'liveNowTools.ts'), 'utf8');
  expect(src).toMatch(/period && !outNow \? notRunningLine\(/);
  expect(src).toMatch(/newDay \? await rowsOfDay\(a, newDay, s\.name\)/);
});
