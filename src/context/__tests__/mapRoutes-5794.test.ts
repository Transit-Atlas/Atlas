import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapRoutesKey, mapRoutesOf, onMapRoutes } from '../MapRoutes';

// CIV-5794 (Ryan: "why without live on do i see less routes with the same filters than with live on"): with the map's
// filters at every 15 min or better, Halifax drew 7 routes on the map and every recorded route on Studio Live. Studio's
// pages now draw only the routes the map's filters keep (the map's own filtered layers), so Live on and off match.
const fc = (names: string[]) => ({ type: 'FeatureCollection' as const, features: names.map(routeShortName => ({ type: 'Feature' as const, geometry: null as never, properties: { routeShortName } })) });

describe('Studio draws the routes the map\'s filters keep (CIV-5794)', () => {
  it('reads each agency\'s kept routes from the map\'s filtered layers', () => {
    const routes = mapRoutesOf({ halifax: fc(['7A', '1', '1', '3']), ttc: fc([]) });
    expect(routes).toEqual({ halifax: ['1', '3', '7A'], ttc: [] });
    expect(mapRoutesKey(routes)).toBe('halifax:1,3,7A|ttc:');
  });
  it('Halifax at every 15 or better: Studio keeps the map\'s 7, drops the rest; nothing filtered when unknown', () => {
    const kept = new Set(['1', '2', '3', '5', '7A', '7B', 'FerD']);
    const segs = ['1', '9A', '7B', '56', 'FerD'].map(route => ({ route }));
    expect(onMapRoutes(segs, kept, s => s.route).map(s => s.route)).toEqual(['1', '7B', 'FerD']);
    expect(onMapRoutes(segs, null, s => s.route)).toHaveLength(5);
  });
  it('Studio Live\'s network lines go through it (its vehicles never do, as on main Live: CIV-6048); the map reports it from its filtered layers', () => {
    const root = join(import.meta.dirname, '..', '..');
    const read = (f: string) => readFileSync(join(root, f), 'utf8');
    expect(read('apps/studio/Live.tsx')).toMatch(/onMapRoutes\(m\.model\.segments, mapRoutes/);
    expect(read('apps/studio/useStudioLiveVehicles.ts')).not.toMatch(/onMapRoutes/);
    expect(read('apps/Interval.tsx')).toMatch(/mapRoutesOf\(mapFilteredLayers\)/);
    expect(read('App.tsx')).toMatch(/<MapRoutesProvider value=\{mapRoutes\}>/);
  });
});
