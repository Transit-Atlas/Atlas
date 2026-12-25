import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// CIV-1092: the layer reads the agency's published stretches file, in every build.
vi.mock('../../../../lib/agencyGeo', () => ({
  fetchAgencyStretches: vi.fn(async (agency: { slug: string }) => [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { agency: agency.slug } }]),
}));
import { fetchAgencyStretches } from '../../../../lib/agencyGeo';
import { loadCorridors } from '../useCorridorsLayer';

const read = (file: string) => readFileSync(resolve(__dirname, '../../../../..', file), 'utf8');

describe('the corridors layer reads the published file', () => {
  it('loads an agency\'s lines through the published-file reader', async () => {
    const features = await loadCorridors({ slug: 'ttc' } as never);
    expect(fetchAgencyStretches).toHaveBeenCalledWith({ slug: 'ttc' });
    expect(features).toHaveLength(1);
  });

  it('the local file is a dev-server fallback only', () => {
    expect(read('src/components/Interval/map/useCorridorsLayer.ts')).toMatch(/if \(published\.length \|\| !import\.meta\.env\.DEV\) return published;/);
  });

  it('the published reader asks for the new stretches key, not the corridors one', () => {
    const src = read('src/lib/agencyGeo.ts');
    expect(src).toContain('dataReleaseAgencyUrl(release, agency.slug, agency.previewOnly, STRETCHES_SUFFIX)');
    expect(read('shared/config.ts')).toContain('stretchesUrl: `${base}/${agencyStretchesKey(slug)}`');
  });
});
