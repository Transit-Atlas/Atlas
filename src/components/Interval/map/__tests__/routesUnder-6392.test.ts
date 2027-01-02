// CIV-6392 (CIV-6048; Ryan: "i literally asked for these both to be brought up to parity"): a click where lines overlap lists the routes
// on Live and did nothing on Studio's Live. Both read the click by one rule (routesUnder) and list them in one panel.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { agencyRoutesUnder, routeKeysOf } from '../routesUnder';

const line = (agencySlug: string, routeId: string, routeShortName = routeId, routeLongName = '') => ({ properties: { agencySlug, routeId, routeShortName, routeLongName } });
const mapWith = (features: unknown[]) => ({ getLayer: (id: string) => (id === 'routes-hit-layer' ? {} : undefined), queryRenderedFeatures: vi.fn(() => features) });
const read = (p: string) => readFileSync(join(import.meta.dirname, '../../../..', p), 'utf8');

describe('the routes under a click (CIV-6392)', () => {
  it('each route once, however many of its lines are there', () => {
    expect(routeKeysOf([line('spokane', '1'), line('spokane', '1'), line('spokane', '7')] as never)).toEqual(['spokane::1', 'spokane::7']);
  });
  it("only the page's agency, within the main map's click distance", () => {
    const map = mapWith([line('spokane', '1'), line('spokane', '7'), line('other', '7')]);
    expect(agencyRoutesUnder(map as never, { x: 100, y: 100 }, 'spokane')).toEqual(['spokane::1', 'spokane::7']);
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith([[88, 88], [112, 112]], { layers: ['routes-hit-layer'] });
    expect(agencyRoutesUnder(mapWith([]) as never, { x: 1, y: 1 }, 'spokane')).toEqual([]);
  });
  it("one rule and one list for both pages, never a copy", () => {
    expect(read('components/Interval/map/useMapClick.ts')).toContain('const uniqueRouteKeys = routeKeysOf(routeHits);');
    expect(read('components/Interval/map/PageMapLayer.tsx')).toMatch(/if \(keys\.length > 0 && routes\.current\?\.onRoutes\(keys, line\)\) return;/);
    for (const f of ['components/Interval/SidebarControls.tsx', 'apps/studio/StudioRouteList.tsx']) {
      expect(read(f), f).toContain('chooserRouteRows(');
      expect(read(f), f).toContain('<DisambiguationPanel');
    }
    expect(read('apps/studio/Live.tsx')).toMatch(/\{meeting \? \(\s*<StudioRouteList/);
  });
});
