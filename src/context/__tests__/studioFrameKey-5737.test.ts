import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { studioFrameKey } from '../StudioMapFrame';

// CIV-5737 (Atlas-Internal#1802, Ryan: "when i click//unclick a route in halifax it changes the view it zoomes way our when i
// unclick the route"): Studio's frame key held the route, so a pick framed the route and an unpick framed the whole network.
// The key is the agency alone: unpicking still leaves the map where it was, and only a new agency frames by this key.
// CIV-6108 replaces CIV-5737's picking half for Live: opening a route moves the map only when it is not already on
// screen, by the shared check in PageMapLayer (openRouteLines), never by this key.
describe("Studio's map key frames for an agency alone; Live routes open by CIV-6108 (CIV-5737, CIV-6108)", () => {
  it('pick then unpick keeps the key, so PageMapLayer never re-frames', () => {
    const before = studioFrameKey('halifax');
    expect(studioFrameKey('halifax')).toBe(before);
    expect(studioFrameKey('ttc')).not.toBe(before);
  });
  it('Studio builds its key from the agency alone', () => {
    const src = readFileSync(join(import.meta.dirname, '../../apps/studio/Studio.tsx'), 'utf8');
    expect(src).toContain('const frameKey = studioFrameKey(v.slug);');
    expect(src).not.toMatch(/studioFrameKey\([^)]*,/);
  });
});
