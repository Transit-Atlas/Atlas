import { describe, expect, it } from 'vitest';
import { leftOutAgencies, renderSummary } from '../audit/compare-dry-runs';
import { NOT_ON_SITE_REASON } from '../../pipeline/reprocessArgs';

const older = (end: string) => ({ status: 'refused', reason: `source zip service ends ${end}, older than the live data's 20270102` });
const report = { agencies: [
  { slug: 'ripta', status: 'processed' }, { slug: 'ttc', ...older('20261221') }, { slug: 'yrt', ...older('20261219') },
  { slug: 'roam', status: 'refused', reason: 'release diff gate: line-lost: 1 line live has is gone (12) (pass --allow roam:line-lost after review)' },
  { slug: 'gost', status: 'skipped', reason: NOT_ON_SITE_REASON }, { slug: 'cta', status: 'processed' },
] };

describe('the dry-run report names every agency it left out (CIV-7101)', () => {
  const leftOut = leftOutAgencies(report, { agencies: report.agencies.map(a => (a.slug === 'cta' ? { slug: 'cta', status: 'failed', reason: 'out of memory' } : a)) }, new Set(['ripta']));

  it('each with its reason, whichever side it is missing from, and none the site does not show', () => {
    expect(leftOut.map(a => a.slug)).toEqual(['cta', 'roam', 'ttc', 'yrt']);
    expect(leftOut[0].reason).toBe('out of memory');
  });
  it('the first line says it is not every agency, and groups the names by reason', () => {
    const first = renderSummary([], { compared: 1, leftOut }).split('\n')[2];
    expect(first).toBe("**Not every agency: 1 of 5 compared, 4 left out.** source zip service ends, older than the live data's (2): ttc, yrt. held by the release gate (line-lost) (1): roam. out of memory (1): cta.");
  });
  it('says nothing of the kind when every agency was compared', () => {
    expect(renderSummary([], { compared: 5, leftOut: [] })).not.toContain('Not every agency');
  });
});
