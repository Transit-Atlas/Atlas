import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { applyLiveOnlyFilters, historyYearLines, LIVE_ONLY_FILTERED_LAYERS } from '../useRouteStyling';
import type { HistoryMapOverlay } from '../../../../context/HistoryMapOverlay';

// CIV-6405: on a past year's History map, other agencies' lines are today's (LA Metro's drew across Big Blue Bus 2013), so
// only that year's lines draw: the open agency's. In the latest year the other agencies stay, as today's map has them.
const overlay = (pastYear: boolean) => ({
  slug: 'a', day: 'Weekday', pastYear,
  yearRoutes: [{ routeShortName: '2', color: '#222' }],
}) as unknown as HistoryMapOverlay;
const shows = (filter: unknown, properties: Record<string, unknown>) =>
  featureFilter(filter as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);
function layerFilters(o: HistoryMapOverlay) {
  const map = { getLayer: vi.fn(() => ({})), setFilter: vi.fn() };
  applyLiveOnlyFilters(map as never, false, null, o);
  return map.setFilter.mock.calls as Array<[string, unknown]>;
}

describe("a past year's History map draws only that year's lines (CIV-6405)", () => {
  it('a past year keeps no other agency, on every local and section layer', () => {
    const calls = layerFilters(overlay(true));
    expect(calls.map(([id]) => id).sort()).toEqual([...LIVE_ONLY_FILTERED_LAYERS].sort());
    for (const [, f] of calls) {
      expect(shows(f, { agencySlug: 'b', routeShortName: '2', day: 'Weekday' })).toBe(false);
      expect(shows(f, { agencySlug: 'a', routeShortName: '2', day: 'Weekday' })).toBe(true);
    }
  });

  it('the latest year keeps the other agencies, as today\'s map has them', () => {
    for (const [, f] of layerFilters(overlay(false))) expect(shows(f, { agencySlug: 'b', routeShortName: '2', day: 'Weekday' })).toBe(true);
  });

  it('the tile layers read the same past-year rule (guard: one rule, both paths)', () => {
    expect(historyYearLines(overlay(true))!.keep).toEqual(historyYearLines(overlay(true))!.yearClause);
    const src = readFileSync(join(__dirname, '../useRouteStyling.ts'), 'utf8');
    expect(src).toMatch(/if \(historyYear\) routeFilter = historyOverlay\?\.pastYear \? historyYear\.yearClause :/);
  });
});
