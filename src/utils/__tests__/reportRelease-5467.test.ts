// CIV-5467 (Strategy's logging review, CIV-5454 item 10): a report names the page, the route and the data release it was
// about, so it can be checked against the same data. The page is the Atlas URL, the route card's lines name the route, and
// the release comes from the release the session loaded (dataRelease.ts), never typed in.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { R2_PUBLIC_URL } from '../../../shared/config';
import { ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../../../shared/artifactSchema';
import { clearDataReleaseCache, loadedReleaseId, resolveDataRelease } from '../../lib/dataRelease';
import { REPORT_DETAIL_LABELS, reportDetails } from '../reportIssue';

afterEach(() => { vi.unstubAllGlobals(); clearDataReleaseCache(); });

describe('reports name the data release (CIV-5467)', () => {
  it('adds the release line before the Atlas URL, which stays last', () => {
    const body = reportDetails([[REPORT_DETAIL_LABELS.agency, 'TTC'], ['Route', '504 King']], 'https://www.transitatlas.fyi/?route=504', 'release-abc123');
    expect(body.split('\n')).toEqual([
      '**Agency:** TTC', '**Route:** 504 King', `**${REPORT_DETAIL_LABELS.dataRelease}:** release-abc123`, '**Atlas URL:** https://www.transitatlas.fyi/?route=504',
    ]);
  });

  it('leaves the line out while no release has loaded', () => {
    expect(reportDetails([], 'https://x.test/', null)).toBe('**Atlas URL:** https://x.test/');
  });

  it('reads the release the session loaded', async () => {
    const release = { releaseId: 'release-test01', pmtilesKey: 'a.pmtiles', overviewPmtilesKey: 'o.pmtiles', agencyPrefix: 'atlas/releases/release-test01/agencies', routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, tileRulesVersion: TILE_RULES_VERSION };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(release), { status: 200 })));
    expect(loadedReleaseId()).toBeNull();
    await resolveDataRelease(R2_PUBLIC_URL);
    expect(loadedReleaseId()).toBe('release-test01');
    expect(reportDetails([], 'https://x.test/')).toContain(`**${REPORT_DETAIL_LABELS.dataRelease}:** release-test01`);
  });
});
