// CIV-5338 (Ryan picked 1, rules-wording.md "Agency place label"): every public agency has a hand-set displayArea,
// the place that runs it, and none is a neighbourhood. The stop-derived `cities` list is only the fallback for new agencies.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agencyShowsValueOf, type ShowsSetting } from '../agencyShows';
import { agencyNames, placeAlreadyInName } from '../agencyName';

const AGENCY_DIR = join(import.meta.dirname, '../../config/agencies');
const agencies = readdirSync(AGENCY_DIR)
  .filter(file => file.endsWith('.json') && file !== 'order.json')
  .map(file => JSON.parse(readFileSync(join(AGENCY_DIR, file), 'utf8')) as {
    slug: string; name?: string; officialName?: string; displayArea?: string; shows?: ShowsSetting; staged?: boolean;
  });
const publicAgencies = agencies.filter(a => agencyShowsValueOf(a, 'map') === 'public');

// Words that only name a part of a city, never the place that runs an agency.
const NEIGHBOURHOOD = /\b(downtown|midtown|uptown|old town|neighbou?rhood|ward|quarter|centre-ville|campus)\b/i;

describe('agency place label (CIV-5338)', () => {
  it('covers the public agencies', () => {
    expect(publicAgencies.length).toBeGreaterThan(600);
  });

  it('every public agency has a displayArea', () => {
    const missing = publicAgencies.filter(a => !a.displayArea?.trim()).map(a => a.slug);
    expect(missing).toEqual([]);
  });

  it('no displayArea is a neighbourhood', () => {
    const bad = agencies.filter(a => a.displayArea && NEIGHBOURHOOD.test(a.displayArea)).map(a => `${a.slug}: ${a.displayArea}`);
    expect(bad).toEqual([]);
  });

  it('hides the place when the name already says it', () => {
    expect(agencyNames({ name: 'King County Metro', displayArea: 'King County' }).card.secondary).toBeUndefined();
    expect(agencyNames({ name: 'TTC', displayArea: 'Toronto' }).card.secondary).toBe('Toronto');
    expect(placeAlreadyInName('York Region Transit', 'York Region')).toBe(true);
    expect(placeAlreadyInName('RTD Denver', 'Metro Denver')).toBe(true);
    expect(placeAlreadyInName('York Adams Transportation Authority', 'York and Adams Counties')).toBe(true);
    expect(placeAlreadyInName('TransLink', 'Metro Vancouver')).toBe(false);
  });

  it('hides a metro-area label the same way for every agency whose name says the city', () => {
    const shown: Record<string, string> = { metrohouston: 'METRO Houston', 'rtd-denver': 'RTD Denver', metrostlouis: 'Metro St. Louis' };
    for (const [slug, name] of Object.entries(shown)) {
      const displayArea = agencies.find(x => x.slug === slug)!.displayArea;
      expect(agencyNames({ name, displayArea }).list.secondary, slug).toBeUndefined();
    }
  });
});
