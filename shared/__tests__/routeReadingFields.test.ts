import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PERIOD_KEYS } from '../rules/periods';
import { routeFilterHeadway } from '../routeHeadwayFilter';
import { allStretches, branchStretches, filterHeadway, firstMainStretch, headwayInHour, hourlyHeadways, MAIN_STRETCH_HOURLY_FIELD, mainStretch, mainStretchHourlyValue, ownStretch } from '../routeReadingFields';
import type { RouteProperties } from '../routeProperties';
import type { ShapeProperties } from '../cardTypes';
import { directionHourly } from '../measuringStop';
import { routeReading } from '../routeReading';
import { MAIN_STRETCH_READINGS_ENABLED } from '../rules/flags';

// CIV-3641 (CIV-3534 Phase 2a): each accessor returns exactly what today's readers read from the field, on real routes
// (release-mx2dgdqx: every weekday row of 26 multi-branch routes across TTC, OC Transpo, TransLink, WMATA and SFMTA).
// The readers' own expressions are written out here as they appear in the app, so a reader moved onto an accessor
// reads the same value.
const fixture = JSON.parse(gunzipSync(readFileSync(join(__dirname, '../../scripts/__tests__/fixtures/reading-parity.json.gz'))).toString()) as Record<string, RouteProperties[]>;
const rows = Object.values(fixture).flat() as Array<RouteProperties & { stretchRole?: string; stretchIndex?: number }>;

describe('route reading accessors return today\'s field reads (CIV-3641)', () => {
  it('reads real rows that carry each field', () => {
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.some(r => r.headwayByHour)).toBe(true);
    expect(rows.some(r => r.stretchMeta?.main)).toBe(true);
    expect(rows.some(r => r.stretchRole === 'tail')).toBe(true);
  });

  it('hourly waits: the field, and each hour of it (routePattern.ts, periodActiveRanges.ts, routeCardTrunk.ts)', () => {
    for (const r of rows) {
      expect(hourlyHeadways(r, 'row')).toEqual(r.headwayByHour ?? undefined);
      for (let h = 0; h < 30; h++) expect(headwayInHour(r, h, 'row')).toBe(r.headwayByHour?.[h]);
    }
  });

  it('stretch readings, through measuringStop (rowTrips.ts, stretchCard.ts, routeRuns.ts, routeCardDirectionGroups.ts)', () => {
    for (const r of rows) {
      expect(mainStretch(r)).toBe(r.stretchMeta?.main ?? null);
      expect(branchStretches(r)).toEqual(r.stretchMeta?.tails ?? []);
      const own = r.stretchRole === 'main' ? r.stretchMeta?.main ?? null : r.stretchRole === 'tail' ? r.stretchMeta?.tails?.[r.stretchIndex ?? 0] ?? null : null;
      expect(ownStretch(r)).toBe(own);
      expect(allStretches(r)).toEqual([...(r.stretchMeta?.main ? [r.stretchMeta.main] : []), ...(r.stretchMeta?.tails ?? [])]);
    }
    for (const list of Object.values(fixture)) {
      expect(firstMainStretch(list)).toBe(list.find(d => d.stretchMeta?.main)?.stretchMeta?.main ?? null);
    }
  });

  it('CIV-3534 Phase 4 (Ryan picked 1): the main-stretch flag is on, and the default reading is the main stretch', () => {
    expect(MAIN_STRETCH_READINGS_ENABLED).toBe(true);
    for (const r of rows) {
      expect(hourlyHeadways(r)).toEqual(hourlyHeadways(r, 'mainStretch'));
      for (let h = 0; h < 30; h++) expect(headwayInHour(r, h)).toBe(headwayInHour(r, h, 'mainStretch'));
    }
    for (const list of Object.values(fixture)) {
      const reading = routeReading(list as unknown as ShapeProperties[], 'midday');
      expect(reading.hours).toEqual(list.map(r => hourlyHeadways(r, 'mainStretch')));
    }
  });

  it('CIV-4166: with the flag on, a row reads its direction\'s main-stretch hours, its own where it has none', () => {
    let differs = 0;
    for (const r of rows) {
      const main = directionHourly(r);
      const expected = main ?? r.headwayByHour ?? undefined;
      expect(hourlyHeadways(r, 'mainStretch')).toEqual(expected);
      for (let h = 0; h < 30; h++) expect(headwayInHour(r, h, 'mainStretch')).toBe(expected?.[h]);
      if (main && JSON.stringify(main) !== JSON.stringify(r.headwayByHour ?? undefined)) differs++;
    }
    // The fixture's branch rows read a different series at the main stretch, so the switch reads something new.
    expect(differs).toBeGreaterThan(0);
    for (const list of Object.values(fixture)) {
      const reading = routeReading(list as unknown as ShapeProperties[], 'midday', 'mainStretch');
      expect(reading.hours).toEqual(list.map(r => hourlyHeadways(r, 'mainStretch')));
    }
  });

  it('CIV-4566: a row carrying the pipeline\'s main-stretch field reads the same hours as one worked out from stretchMeta', () => {
    let carried = 0;
    for (const r of rows) {
      const built = { ...r, [MAIN_STRETCH_HOURLY_FIELD]: mainStretchHourlyValue(r) };
      expect(hourlyHeadways(built, 'mainStretch')).toEqual(hourlyHeadways(r, 'mainStretch'));
      expect(hourlyHeadways(built, 'row')).toEqual(hourlyHeadways(r, 'row'));
      if (built[MAIN_STRETCH_HOURLY_FIELD]) carried++;
    }
    expect(carried).toBeGreaterThan(0);
    // The field wins where it is set: a row whose stretchMeta was dropped still reads it.
    const r = rows.find(x => mainStretchHourlyValue(x));
    const field = mainStretchHourlyValue(r!);
    expect(hourlyHeadways({ ...r!, stretchMeta: null, [MAIN_STRETCH_HOURLY_FIELD]: field }, 'mainStretch')).toEqual(field);
  });

  it('filter number: the same function as shared/routeHeadwayFilter.ts, every period', () => {
    expect(filterHeadway).toBe(routeFilterHeadway);
    for (const r of rows.slice(0, 200)) for (const p of PERIOD_KEYS) expect(filterHeadway(r, p)).toBe(routeFilterHeadway(r, p));
  });
});
