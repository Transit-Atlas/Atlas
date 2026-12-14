/**
 * #1618 (CIV-5250): choosing an agency in Live (or Studio's no-data note) frames the agency's routes, from the agency index,
 * not the Live polling area (Burlington's reaches Milton and Toronto's edge, so the pick opened at z10 with Burlington in a
 * corner). One reader, agencyFrameBounds; the guard fails if a camera request frames LIVE_AGENCY_BBOXES directly again.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agencyFrameBounds } from '../useAgencyData';
import { LIVE_AGENCY_BBOXES } from '../../../shared/livePollingConfig';
import type { Agency } from '../../App';

const burlington = { slug: 'burlington', center: [43.3255, -79.799], bbox: [43.25, -79.9, 43.42, -79.72] } as unknown as Agency;

describe('agencyFrameBounds (#1618)', () => {
  it("frames the agency's routes, west-south-east-north, inside its Live polling area", () => {
    const b = agencyFrameBounds([burlington], 'burlington', LIVE_AGENCY_BBOXES.burlington)!;
    expect(b).toEqual([-79.9, 43.25, -79.72, 43.42]);
    const [w, s, e, n] = LIVE_AGENCY_BBOXES.burlington;
    expect((b[2] - b[0]) * (b[3] - b[1])).toBeLessThan((e - w) * (n - s) / 4);
  });
  it('falls back to the Live area for an agency the index lacks, and to nothing without one', () => {
    expect(agencyFrameBounds([], 'ttc', LIVE_AGENCY_BBOXES.ttc)).toEqual(LIVE_AGENCY_BBOXES.ttc);
    expect(agencyFrameBounds([], 'nowhere')).toBeNull();
  });
  it('no Live or Studio camera request frames the Live polling area directly', () => {
    for (const f of ['src/apps/live/LiveVehicles.tsx', 'src/apps/live/liveVehicles/useLiveResolvedVehicles.ts', 'src/apps/live/liveVehicles/useLiveRouteList.ts', 'src/apps/studio/Studio.tsx']) {
      const src = readFileSync(resolve(__dirname, '../../..', f), 'utf8');
      expect(src, f).not.toMatch(/(?:const|let)\s+\w+\s*=\s*LIVE_AGENCY_BBOXES\[slug\]/);
      // CIV-5579: LiveVehicles.tsx's camera requests moved into the hooks split out of it.
      if (f !== 'src/apps/live/LiveVehicles.tsx') expect(src, f).toMatch(/agencyFrameBounds\(/);
    }
  });
});
