// CIV-5958 (#1855): the app skips release reads by agencyInPublicRelease; the release is built from the agencies reprocess
// picks, so both must give the same answer.
import { describe, expect, it } from 'vitest';
import { agencyInPublicRelease, agencySlugsWithValue } from '../../shared/agencyShows';
import { isReprocessTarget } from '../reprocessArgs';

describe('reprocess targets = agencies the app reads from the release', () => {
  it('agrees for public, hidden and beta-only agencies', () => {
    const slugs = ['ttc', ...agencySlugsWithValue('map', 'mac').slice(0, 3), ...agencySlugsWithValue('map', 'preview').slice(0, 3)];
    expect(slugs.length).toBeGreaterThan(2);
    for (const slug of slugs) expect(isReprocessTarget({ slug, lastRefreshedAt: '2026-12-15' }), slug).toBe(agencyInPublicRelease({ slug }));
  });
});
