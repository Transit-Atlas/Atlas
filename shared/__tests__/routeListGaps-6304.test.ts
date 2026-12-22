import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeListGaps, type NetworkGapsNow } from '../liveGapsNow';

// CIV-6304 step 1 (Ryan: "Do we need to refactor anything in Studio to share code with the regular map?"): the route
// list's live gap dots come from one builder on Live and Studio's Live, never two copies.
const gap = (median: number) => ({ from: null, longest: median + 2, median });
const answer: NetworkGapsNow = { agency: 'a', now: 0, routes: { geo9: [{ directionId: 0, gap: gap(6) }, { directionId: 1, gap: gap(9) }], '5': [{ directionId: 0, gap: null }] } };

describe('routeListGaps (CIV-6304)', () => {
  it('takes the first key with a reading and its slower direction; a route with none is absent', () => {
    const out = routeListGaps([
      { agency: 'a', shortName: '9', keys: ['geo9', '9'] },
      { agency: 'a', shortName: '7', keys: [null, '7'] },
      { agency: 'a', shortName: '5', keys: ['5'] },
      { agency: 'b', shortName: '1', keys: ['1'] },
    ], ag => (ag === 'a' ? answer : null), (ag, n) => `${ag}::${n}`);
    expect([...out.keys()]).toEqual(['a::9']);
    expect(out.get('a::9')?.median).toBe(9);
  });
  it('both Live pages build their list gaps through it', () => {
    for (const f of ['../../src/apps/live/LiveVehicles.tsx', '../../src/apps/studio/Live.tsx']) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      expect(src).toContain('routeListGaps as buildRouteListGaps');
      expect(src).not.toContain('slowerDirectionGap(');
    }
  });
  it("Studio's list gives held routes their dot too (CIV-6471), as main Live's list leaves no route out", () => {
    const src = readFileSync(join(__dirname, '../../src/apps/studio/Live.tsx'), 'utf8');
    expect(src).toContain('buildRouteListGaps([...s.routes, ...s.held].map(');
  });
});
