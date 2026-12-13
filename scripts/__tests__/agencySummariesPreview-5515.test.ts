// CIV-5515 (#1715): the agency page summaries fetch only agencies in the public release. A preview-only agency (Metz) is set
// aside, not fetched: it used to 404 on every publish and be logged as "1 kept from the previous run".
import { describe, expect, it } from 'vitest';
import { splitReleaseTargets } from '../build/build-agency-page-summaries';

const agencies = [
  { slug: 'hsr' },
  { slug: 'metz', shows: 'preview' },
  { slug: 'ttc' },
] as never[];

describe('splitReleaseTargets (CIV-5515)', () => {
  it('fetches public agencies and sets preview-only ones aside', () => {
    const { targets, preview } = splitReleaseTargets(agencies, new Set());
    expect((targets as { slug: string }[]).map(a => a.slug)).toEqual(['hsr', 'ttc']);
    expect((preview as { slug: string }[]).map(a => a.slug)).toEqual(['metz']);
  });
  it('honours --only, and a named preview agency is still set aside', () => {
    const { targets, preview } = splitReleaseTargets(agencies, new Set(['metz', 'ttc']));
    expect((targets as { slug: string }[]).map(a => a.slug)).toEqual(['ttc']);
    expect((preview as { slug: string }[]).map(a => a.slug)).toEqual(['metz']);
  });
});
