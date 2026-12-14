/**
 * CIV-5447 (#2369): King County Metro's streetcar exclusion (CIV-1951) is there so the map doesn't draw them twice
 * (seattle-streetcar reads the same feed). seattle-streetcar has no History, so History's rebuild keeps them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { historyFeedConfig } from '../historyFeedConfig';

const kcm = JSON.parse(readFileSync(join(import.meta.dirname, '../../config/agencies/kingcountymetro.json'), 'utf8'));

describe('History keeps routes the map excludes only to avoid drawing them twice (CIV-5447)', () => {
  it('King County Metro: History is built without the streetcar exclusion; the map keeps it', () => {
    expect(kcm.excludeRouteShortNames).toEqual(['South Lake Union Streetcar', 'First Hill Streetcar']);
    expect(historyFeedConfig(kcm).excludeRouteShortNames).toBeUndefined();
    expect(kcm.excludeRouteShortNames).toHaveLength(2);
  });

  it('an agency without the flag keeps its exclusion in History too', () => {
    const other = { slug: 'x', excludeRouteShortNames: ['Shuttle'] };
    expect(historyFeedConfig(other)).toBe(other);
  });
});
