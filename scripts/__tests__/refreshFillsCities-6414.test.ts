import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-6414: a new agency never got a city list (search and the agency list read it) unless a chat ran backfill-cities by
// hand. The write refresh now fills every missing list, before the index is rebuilt from config, and leaves existing ones.
const yml = readFileSync('.github/workflows/refresh-feeds.yml', 'utf8');
const script = readFileSync('scripts/feeds/backfill-cities.ts', 'utf8');

describe('the write refresh fills missing agency city lists (CIV-6414)', () => {
  it('runs backfill-cities --write --missing in every run, before the index and catalogs are rebuilt', () => {
    const fill = yml.indexOf('backfill-cities.ts --write --missing');
    const index = yml.indexOf('- name: Regenerate the agency index and catalogs');
    expect(fill).toBeGreaterThan(0);
    expect(fill).toBeLessThan(index);
    expect(yml.slice(yml.lastIndexOf('- name:', fill), fill)).not.toContain('if:'); // a no-write run too, in its own checkout (CIV-7769)
  });

  it('--missing skips an agency that already has a list', () => {
    expect(script).toMatch(/if \(missingOnly && Array\.isArray\(agency\.cities\) && agency\.cities\.length > 0\) continue;/);
  });
});
