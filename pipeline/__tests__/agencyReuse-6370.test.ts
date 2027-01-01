import { describe, expect, it } from 'vitest';
import { agencyFileKey, agencyHolder, agencyPrefixFor, agencyReuseHolders, type AgencyFilePointer } from '../../shared/agencyReuse';
import { agencyReuseError } from '../releaseGuard';
import { ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../../shared/artifactSchema';
import { dataReleaseAgencyDayUrl, dataReleaseAgencyUrl, type DataRelease } from '../../src/lib/dataRelease';
import { releasePublishError, type ReleaseManifest } from '../releaseGuard';
import { rollbackFileKeys } from '../releaseRollback';
import { liveBaselinePointer, livePrefixesOf, releaseBaselineReader } from '../releaseDiff';

// CIV-6370 phase 1: every reader of a release's agency files follows the pointer's agencyReuse (slug -> the earlier
// release holding that agency's files). Releases still name none; these pin what readers do once one does.
const pointer: AgencyFilePointer = {
  releaseId: 'release-b',
  agencyPrefix: 'atlas/releases/release-b/agencies',
  agencyReuse: { ttc: 'release-a' },
};

describe('agencyReuse', () => {
  it('reads a reused agency from its holder and every other agency from the release itself', () => {
    expect(agencyHolder(pointer, 'ttc')).toBe('release-a');
    expect(agencyHolder(pointer, 'yrt')).toBe('release-b');
    expect(agencyFileKey(pointer, 'ttc')).toBe('atlas/releases/release-a/agencies/ttc.json');
    expect(agencyFileKey(pointer, 'ttc', '-sections')).toBe('atlas/releases/release-a/agencies/ttc-sections.json');
    expect(agencyFileKey(pointer, 'yrt', '-stop-edges')).toBe('atlas/releases/release-b/agencies/yrt-stop-edges.json');
    expect(agencyPrefixFor({ ...pointer, agencyPrefix: 'atlas/releases/release-b/agencies/' }, 'yrt')).toBe('atlas/releases/release-b/agencies');
  });

  it('a pointer without the map (every release today) reads exactly as before', () => {
    const today = { releaseId: 'release-b', agencyPrefix: 'atlas/releases/release-b/agencies' };
    expect(agencyFileKey(today, 'ttc')).toBe('atlas/releases/release-b/agencies/ttc.json');
    expect(agencyFileKey({ ...today, agencyReuse: { ttc: 'release-b' } }, 'ttc')).toBe('atlas/releases/release-b/agencies/ttc.json');
    expect(agencyReuseHolders(today)).toEqual([]);
  });

  it('lists the holders and refuses a malformed map', () => {
    expect(agencyReuseHolders({ ...pointer, agencyReuse: { ttc: 'release-a', grt: 'release-a', yrt: 'release-b' } })).toEqual(['release-a']);
    expect(agencyReuseError(pointer)).toBeNull();
    expect(agencyReuseError({})).toBeNull();
    expect(agencyReuseError({ agencyReuse: ['release-a'] })).toContain('not a slug');
    expect(agencyReuseError({ agencyReuse: { ttc: 'atlas/releases/release-a' } })).toContain('ttc');
  });
});

describe('readers follow agencyReuse', () => {
  const release: DataRelease = {
    ...pointer,
    pmtilesKey: 'atlas/releases/release-b/atlas.pmtiles',
    overviewPmtilesKey: 'atlas/releases/release-b/atlas-overview.pmtiles',
    routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
  };

  it('the site fetches a reused agency from its holder, versioned by the holder', () => {
    expect(dataReleaseAgencyUrl(release, 'ttc')).toMatch(/\/atlas\/releases\/release-a\/agencies\/ttc\.json\?v=release-a$/);
    expect(dataReleaseAgencyUrl(release, 'ttc', false, '-sections')).toMatch(/\/release-a\/agencies\/ttc-sections\.json\?v=release-a$/);
    expect(dataReleaseAgencyUrl(release, 'yrt')).toMatch(/\/release-b\/agencies\/yrt\.json\?v=release-b$/);
    expect(dataReleaseAgencyDayUrl(release, 'ttc', 'Weekday')).toMatch(/\/release-a\/agencies\/ttc-day-weekday\.json\?v=release-a$/);
  });

  const manifest: ReleaseManifest = {
    ...pointer,
    agencyReuse: { ttc: 'release-a' },
    generatedAt: '2026-10-10T12:00:00.000Z',
    routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
    tileRulesVersion: TILE_RULES_VERSION,
    pmtilesKey: 'atlas/releases/release-b/atlas.pmtiles',
    overviewPmtilesKey: 'atlas/releases/release-b/atlas-overview.pmtiles',
  };
  const evidence = (agencyStamps: Record<string, unknown>, agencyStampHolders?: Record<string, string>) => ({
    local: manifest, remote: { ...manifest }, current: null, pmtilesName: 'release-b', overviewPmtilesName: 'release-b', agencyStamps, agencyStampHolders,
  });

  it("publish's stamp check expects a reused agency to carry its holder's stamp", () => {
    expect(releasePublishError(evidence({ ttc: 'release-a', yrt: 'release-b' }, { ttc: 'release-a' }))).toBeNull();
    expect(releasePublishError(evidence({ ttc: 'release-b' }, { ttc: 'release-a' }))).toContain('ttc=release-b (expected release-a)');
    expect(releasePublishError(evidence({ ttc: 'release-a' }))).toContain('ttc=release-a');
    expect(releasePublishError({ ...evidence({ yrt: 'release-b' }), local: { ...manifest, agencyReuse: { ttc: 'nope' } } })).toContain('agencyReuse');
  });

  it('rollback checks each agency where the target holds it', () => {
    expect(rollbackFileKeys(manifest, ['ttc', 'yrt'])).toEqual(expect.arrayContaining([
      'atlas/releases/release-a/agencies/ttc.json',
      'atlas/releases/release-b/agencies/yrt.json',
    ]));
  });

  it("the refresh's live baseline reads each agency from its holder", async () => {
    const files: Record<string, string> = {
      'atlas/release.json': JSON.stringify(pointer),
      'atlas/releases/release-a/agencies/ttc.json': JSON.stringify({ type: 'FeatureCollection', features: [] }),
    };
    const get = async (key: string) => files[key] ?? null;
    const prefixesFor = livePrefixesOf(await liveBaselinePointer(get));
    expect(prefixesFor('ttc')).toEqual(['atlas/releases/release-a/agencies', 'atlas']);
    expect(prefixesFor('yrt')).toEqual(['atlas/releases/release-b/agencies', 'atlas']);
    expect(await releaseBaselineReader(get)('ttc')).not.toBeNull();
  });
});
