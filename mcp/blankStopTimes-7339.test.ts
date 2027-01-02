/** CIV-7339: an agency's `blankStopTimes` (kept by the refresh) reaches Atlas Studio, where its stops keep the route's own words if a bus has no printed time. */
import { expect, it } from 'vitest';
import { buildAgencyCatalog } from '../shared/agencyCatalog';
import { slimCatalog } from './splitBuild';

it('carries the setting through the catalog, and nothing where it is absent', () => {
  const entry = { slug: 'example', name: 'Example Transit', region: 'Colorado', feedUrl: 'https://example.com/a.zip' };
  const [set, unset] = [{ ...entry, blankStopTimes: true }, entry].map(e => slimCatalog(buildAgencyCatalog([e], 'public').agencies as never)[0]);
  expect(set.blankStopTimes).toBe(true);
  expect(unset).not.toHaveProperty('blankStopTimes');
});
