import { describe, expect, it } from 'vitest';
import { releaseSlugs } from '../audit-card-text';

// CIV-4605 (Atlas-Internal #1384): the card-text check reads the live release, which has files only for publicly shown
// agencies; a hidden or Mac-only one was listed as "no agency file".
describe('releaseSlugs (CIV-4605)', () => {
  it('keeps publicly shown agencies and skips Mac-only and hidden ones', () => {
    expect(releaseSlugs([
      { slug: 'ttc' },
      { slug: 'siskiyou', shows: 'mac' },
      { slug: 'gone', shows: 'nowhere' },
      { slug: 'lyon', shows: { default: 'mac' } },
      { slug: 'mapOnly', shows: { default: 'mac', map: 'public' } },
    ])).toEqual(['ttc', 'mapOnly']);
  });
});
