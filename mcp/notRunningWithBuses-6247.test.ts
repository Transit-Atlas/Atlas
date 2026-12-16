/**
 * CIV-6247: Live's card and route_now share one line for a route with no trip under way. At 5:34 AM TTC 86 read "Not running right
 * now." with its morning's first buses out: route_now leaves the line out with a vehicle of the route in its reading, and before
 * 6 AM reads the new day's rows too (shared/liveScheduledHeadway.ts notRunningLine, tested there).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { routeHasVehicleOut } from './liveNowTools';

it("a fresh reading with the route's own vehicle in it means it runs; another route's, or an old reading, doesn't", () => {
  const reading = { vehicles: [{ r: '86' }, { r: '504' }] };
  expect(routeHasVehicleOut(reading, new Set(['86']), false)).toBe(true);
  expect(routeHasVehicleOut(reading, new Set(['12']), false)).toBe(false);
  expect(routeHasVehicleOut(reading, new Set(['86']), true)).toBe(false);
  expect(routeHasVehicleOut(undefined, new Set(['86']), false)).toBe(false);
});

it('route_now asks both before it says a route is not running', () => {
  const src = readFileSync(join(import.meta.dirname, 'liveNowTools.ts'), 'utf8');
  expect(src).toMatch(/period && !outNow \? notRunningLine\(/);
  expect(src).toMatch(/rowsOfDay\(a, dayTypeOfDow\(clock\.dow\), s\.name\)/);
});
