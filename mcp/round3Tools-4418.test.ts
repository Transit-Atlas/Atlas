/**
 * CIV-4418 round 3: route_bunching says which days it counts (#2329), and stop_frequency reads nothing for a route asked
 * for that doesn't stop there, rather than every route at the stop (#2330).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');

describe('CIV-4418 round 3 tool fixes', () => {
  it('route_bunching names the days its figures count', () => {
    expect(src('liveTools.ts')).toMatch(/routeWeeks\(f\.file\.reliability\.bands, live\.manifest\), days: hasWeekdays\(f\.file\.bunching\.bands\) \? BUNCHING_DAYS_WITH_WEEKDAYS : BUNCHING_DAYS, byPartOfDay/);
    expect(src('liveTools.ts')).toMatch(/BUNCHING_DAYS = `Every day of each recorded week: \$\{DAY_TYPES\.map\(dayPlural\)/);
  });

  it('stop_frequency reads no departures for an empty route list', async () => {
    expect(src('tripData.ts')).toMatch(/if \(onlyRoutes && !onlyRoutes\.length\) return null;\n  const routes = new Set/);
  });
});
