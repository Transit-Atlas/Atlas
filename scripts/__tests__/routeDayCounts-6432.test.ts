import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { HEADWAY_TIERS, PUBLIC_TIER_MAXES } from '../../shared/config';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { FILTER_LEVELS, INFREQUENT_ABOVE, emptyCounts, routeDayCountLines, sideCounts, type RouteDay, type SideCounts } from '../audit/routeDayCounts';
import { renderSummary } from '../audit/compare-dry-runs';

const root = path.join(__dirname, '../..');
const fixture = JSON.parse(readFileSync(path.join(root, 'scripts/__fixtures__/headway-filter-routes.json'), 'utf8')) as {
  agencies: Record<string, Array<{ properties: Record<string, unknown> }>>;
};
const miway = () => {
  const features = JSON.parse(JSON.stringify(fixture.agencies.miway));
  normalizeRouteFilterFeatures(features);
  return features as Array<{ properties: Record<string, unknown> }>;
};

const day = (allDay: number | null, bestPart: number | null): RouteDay => ({
  allDay, bestPart, passes: Object.fromEntries(FILTER_LEVELS.map(m => [m, allDay != null && allDay <= m])),
});
const side = (rows: Record<string, RouteDay>, history: Record<string, 'figure' | 'limited' | 'blank'> = {}): SideCounts =>
  ({ routeDays: new Map(Object.entries(rows)), history: new Map(Object.entries(history)) });

describe('CIV-6432: the dry-run compare counts infrequent flips, filter levels, History and all-day vs its parts', () => {
  it('reads the map\'s own levels and Infrequent grade, never retyped', () => {
    expect(FILTER_LEVELS).toEqual(HEADWAY_TIERS.flatMap(t => (t.max === Infinity ? [] : [t.max])));
    expect(FILTER_LEVELS).toEqual(expect.arrayContaining([15, 30, 60]));
    expect(INFREQUENT_ABOVE).toBe(Math.max(...PUBLIC_TIER_MAXES));
    const src = readFileSync(path.join(root, 'scripts/audit/routeDayCounts.ts'), 'utf8');
    expect(src).not.toMatch(/\[\s*15\s*,\s*30\s*,\s*60\s*\]/);
  });

  it('counts flips to and from Infrequent, filter entries and leaves, and all-day better than every part', () => {
    const base = side({ 'a|1|Weekday': day(75, 80), 'a|2|Weekday': day(20, 20), 'a|3|Weekday': day(12, 15) }, { 'a|1': 'figure', 'a|2': 'figure' });
    const change = side({ 'a|1|Weekday': day(40, 45), 'a|2|Weekday': day(70, 70), 'a|3|Weekday': day(12, 15), 'a|4|Weekday': day(9, 9) },
      { 'a|1': 'limited', 'a|4': 'figure', 'b|9': 'figure' });
    const lines = routeDayCountLines(base, change).join('\n');
    expect(lines).toContain(`over ${INFREQUENT_ABOVE} min): 1 route-days go to it (a 2 Weekday); 1 leave it (a 1 Weekday)`);
    expect(lines).toContain('Filter 60 min or better, all day: 2 route-days enter (a 1 Weekday, a 4 Weekday); 1 leave (a 2 Weekday)');
    expect(lines).toContain('Filter 15 min or better, all day: 1 route-days enter (a 4 Weekday); 0 leave');
    expect(lines).toContain('History: 2 routes join (a 4, b 9), 1 leave (a 2), 1 move between a figure, Limited and blank (a 1); agencies: 1 join (b), 0 leave');
    expect(lines).toContain('better than its best part of the day (should be 0): 2 route-days on the change side (a 1 Weekday, a 3 Weekday); 2 on the base side');
  });

  it('reads real route rows with the app\'s rules: identical sides count no change', () => {
    const counts = sideCounts('miway', miway());
    expect(counts.routeDays.size).toBeGreaterThan(0);
    expect(counts.history.size).toBeGreaterThan(0);
    const lines = routeDayCountLines(counts, sideCounts('miway', miway()));
    expect(lines.filter(l => / [1-9]\d* (route-days (go|enter)|routes join)/.test(l))).toEqual([]);
  });

  it('a route gone from the change side leaves History and every filter level it passed', () => {
    const features = miway();
    const base = sideCounts('miway', features);
    const change = sideCounts('miway', features.filter(f => f.properties.routeShortName !== '3'));
    const lines = routeDayCountLines(base, change).join('\n');
    expect(lines).toMatch(/History: 0 routes join, 1 leave \(miway /);
  });

  it('the summary shows the section', () => {
    const md = renderSummary([], { compared: 1, counts: routeDayCountLines(emptyCounts(), emptyCounts()) });
    expect(md).toContain('### All-day figures, filters and History (CIV-6432)');
  });

  it('a rebuild FATAL line names the failed agencies (CIV-6386 said only "1 agencies failed")', () => {
    const wf = readFileSync(path.join(root, '.github/workflows/rebuild-release.yml'), 'utf8');
    const fatals = wf.match(/fatal = f["'][^\n]*agencies failed[^\n]*/g) ?? [];
    expect(fatals).toHaveLength(2);
    for (const line of fatals) expect(line).toContain(': {names}');
  });
});
