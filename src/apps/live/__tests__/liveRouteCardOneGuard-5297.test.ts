// CIV-5297 (Ryan, 2026-12-12: "like should the live card ui in studio look more like this"): main Live and Studio's Live
// pages draw one Live route card, LiveRouteCardView, never their own assembly of the map's route card.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (...p: string[]) => readFileSync(resolve(__dirname, '..', '..', ...p), 'utf8');

describe('one Live route card (CIV-5297)', () => {
  it('main Live and Studio draw LiveRouteCardView', () => {
    expect(read('live', 'LiveVehicles.tsx')).toMatch(/<LiveRouteCardView\b/);
    expect(read('studio', 'RouteRightNow.tsx')).toMatch(/<LiveRouteCardView\b/);
  });
  it('neither builds RouteCardHeadway itself', () => {
    for (const f of [['live', 'LiveVehicles.tsx'], ['studio', 'RouteRightNow.tsx'], ['studio', 'Live.tsx'], ['studio', 'LiveVehiclesOnly.tsx']]) {
      expect(read(...f)).not.toMatch(/<RouteCardHeadway\b/);
    }
  });
  it("Studio's route panels pass their back link to it", () => {
    expect(read('studio', 'Live.tsx')).toMatch(/<RouteRightNow[^>]*card=\{\{/s);
    expect(read('studio', 'LiveVehiclesOnly.tsx')).toMatch(/<RouteRightNow[^>]*card=\{\{/s);
  });
});
