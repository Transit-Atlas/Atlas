import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { studioAgencyToFollow } from '../studioAgency';

// CIV-5797: Ryan opened Studio Live over Buffalo ("No Live data for the NFTA yet."), panned to Toronto and the NFTA note
// stayed; the other way, Live turned off over Toronto and on again over Buffalo showed the TTC card. The page follows the
// agency at the map's centre, without moving the map.
describe('Studio follows the agency at the map\'s centre (CIV-5797)', () => {
  it('panned from Buffalo to Toronto, the NFTA page moves to the TTC', () => {
    expect(studioAgencyToFollow('nfta', ['ttc', 'go'], true, 'ttc')).toBe('ttc');
  });
  it('stays while the centre is still in its agency\'s area, or over no agency at all', () => {
    expect(studioAgencyToFollow('ttc', ['ttc', 'yrt'], true, 'yrt')).toBeNull();
    expect(studioAgencyToFollow('ttc', [], true, null)).toBeNull();
  });
  it('a pick from the Agencies menu holds until the map moves to another agency\'s area', () => {
    expect(studioAgencyToFollow('hamilton', ['ttc'], false, 'ttc')).toBeNull();
    expect(studioAgencyToFollow('hamilton', ['drt'], true, 'drt')).toBe('drt');
  });
  it('reopening reads the map\'s centre now, and an open page follows it, from the same centre source as the map\'s Now', () => {
    const studio = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'studio', 'Studio.tsx'), 'utf8');
    expect(studio).toMatch(/const atMapNow = closed \? studioAgencyAtMap\(window\.location\.search/);
    expect(studio).toMatch(/const target = closed && atMapNow \? atMapNow : slug/);
    expect(studio).toMatch(/studioAgencyToFollow\(slug, centreSlugs/);
    expect(readFileSync(join(import.meta.dirname, '..', '..', 'App.tsx'), 'utf8')).toMatch(/<Studio [^>]*centreSlugs=\{centreAgencySlugs\}/);
  });
});
