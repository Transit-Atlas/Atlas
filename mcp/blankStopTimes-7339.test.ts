/** CIV-7339: which agencies' stops keep the route's own words where a bus has no printed time is set in each agency's own file (`blankStopTimes`). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAgencyCatalog } from '../shared/agencyCatalog';
import { slimCatalog } from './splitBuild';

const config = (slug: string) => JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as Record<string, unknown>;

describe('the agencies that leave stop times blank', () => {
  it('reach Atlas Studio through the catalog', () => {
    const catalog = buildAgencyCatalog([{ ...config('winter-park'), name: 'Winter Park' }], 'production').agencies;
    expect(slimCatalog(catalog as never)[0].blankStopTimes).toBe(true);
  });
  it('leave out those with a bus that only calls twice, and those Atlas fills in', () => {
    for (const slug of ['advance-transit', 'mbta', 'lynx']) expect(config(slug).blankStopTimes, slug).toBeUndefined();
  });
});
