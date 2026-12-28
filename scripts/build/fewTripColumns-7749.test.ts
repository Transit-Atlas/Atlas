/** CIV-7749 (Strategy, 2026-12-27): a part of the day with at least one trip and no wait says "Irregular"; a dash means no trip in it. Real rows, December 27. */
import { describe, expect, it } from 'vitest';
import saved from '../../shared/__tests__/fixtures/few-trip-columns-7749.json';
import type { ShapeProperties } from '../../shared/cardTypes';
import { routeFilterReading } from '../../shared/routeHeadwayFilter';
import { routeReading } from '../../shared/routeReading';
import { periodFigure, someTripsText } from '../../mcp/atlasData/figures';
import { rushHourOnlyAgency } from '../../shared/agencyPages';
import { agencyPageSummary } from './agencyPageSummary';

type Rows = Parameters<typeof agencyPageSummary>[0];
const rowsOf = (key: keyof typeof saved) => structuredClone(saved[key]) as unknown as Rows;
const irregular = (key: keyof typeof saved) => agencyPageSummary(rowsOf(key), key.split('|')[0], null).routes[0].noRegular ?? [];
const propsOf = (key: keyof typeof saved) => rowsOf(key).map(f => f.properties as unknown as ShapeProperties);

describe('CIV-7749: agency page columns with only a few trips', () => {
  it('Burlington 48 is Irregular where it has a trip, and keeps its dash in the evening', () => {
    expect(irregular('burlington|48')).toEqual(['midday', 'am', 'pm']);
  });
  it('one trip is enough: Bee-Line 38 one way in the morning, and none at midday', () => {
    expect(irregular('beeline|38')).toEqual(['am', 'pm']);
    expect(irregular('akron|61')).toEqual(['midday', 'am', 'pm']);
  });
  it('leaves a part-week route and an on-demand route as they were', () => {
    expect(irregular('comox-valley|14')).toEqual(['midday', 'am', 'pm']);
    expect(irregular('annapolis|Orange')).toEqual([]);
  });
  it('keeps VRE, ACE and Stanford "rush hour only": a few midday trips are not regular service (Strategy, 2026-12-27)', () => {
    for (const slug of ['vre', 'ace', 'stanford'] as const) {
      const page = agencyPageSummary(rowsOf(slug), slug, null);
      expect(page.routes.some(r => r.noRegular?.includes('midday')), slug).toBe(true);
      expect(rushHourOnlyAgency(page), slug).toBe(true);
    }
  });
  it('says so in the app\'s lists too, gives the map no number, and Atlas Studio still counts the trips', () => {
    const rows = propsOf('burlington|48');
    expect(routeReading(rows, 'midday').text()).toBe('Irregular');
    expect(routeReading(rows, 'evening').text()).toBeNull();
    expect(routeReading(rows, 'midday').wait).toBeNull();
    expect(routeFilterReading(rows, 'midday').wait).toBeNull();
    const route = { rows } as unknown as Parameters<typeof periodFigure>[0];
    expect(periodFigure(route, 'midday').shown).toBe(someTripsText(1));
    expect(periodFigure(route, 'evening').shown).toBe('no service');
  });
});
