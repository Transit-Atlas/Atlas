import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAgencyCatalog } from '../../shared/agencyCatalog';
import { countryForRegion } from '../../shared/regionCountry';

// CIV-5779: every US agency config names its National Transit Database id (ntdId, the 5-digit NTD ID), or says why it
// has none (ntdIdMissing), so NTD files (the 2025 demand-response coverage set, CIV-3225) match agencies exactly.
const DIR = 'config/agencies';
const configs = readdirSync(DIR)
  .filter(f => f.endsWith('.json') && f !== 'order.json')
  .map(f => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Record<string, unknown> & { slug: string; region?: string });
const us = configs.filter(c => countryForRegion(c.region) === 'United States');

describe('US agency configs carry an NTD id or a reason (CIV-5779)', () => {
  it('there are US configs to check', () => {
    expect(us.length).toBeGreaterThan(400);
  });
  it('each has exactly one of ntdId (5 digits) or ntdIdMissing (a reason)', () => {
    const bad = us.filter(c => {
      const id = c.ntdId, why = c.ntdIdMissing;
      const hasId = typeof id === 'string' && /^\d{5}$/.test(id);
      const hasWhy = typeof why === 'string' && why.trim().length > 0;
      return hasId === hasWhy;
    }).map(c => c.slug);
    expect(bad).toEqual([]);
  });
  it('legitimate: non-US configs carry neither', () => {
    expect(configs.filter(c => countryForRegion(c.region) !== 'United States' && ('ntdId' in c || 'ntdIdMissing' in c)).map(c => c.slug)).toEqual([]);
  });
  it('the public catalog never carries them', () => {
    const catalog = buildAgencyCatalog(configs, 'dev').agencies as unknown as Array<Record<string, unknown>>;
    expect(catalog.filter(a => 'ntdId' in a || 'ntdIdMissing' in a)).toEqual([]);
  });
});
