import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { addMapLayers, LIVE_CONTEXT_LAYER_IDS } from '../mapLayers';
import { routeKeyMatchExpression } from '../../../../../shared/tileFilterExprs';
import { RESEARCH_OVERLAY_LAYERS, ROUTE_LAYER_IDS, ROUTE_LINE_LAYER_FADE } from '../routeStyle';
import { selectedRouteFadeMatch, studioAgencyFocus } from '../selectedRouteFadeMatch';

/**
 * CIV-3837 (Ryan, 2026-12-02, after CIV-3824 and CIV-3814 each found a layer that skipped the selected-route fade:
 * "Should that be refactored?"): one function (routeStyle's selectedRouteFade) gives every route line layer its fade,
 * and this guard lists every line layer the map draws, from the layer definitions themselves, so a new one can't skip it.
 */
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** The line layers addMapLayers adds, from a stand-in map that records them. */
function lineLayerIds(): string[] {
  const layers: { id: string; type: string }[] = [];
  const map = new Proxy({}, {
    get: (_t, name) => name === 'addLayer' ? (layer: { id: string; type: string }) => { layers.push(layer); }
      : name === 'getLayer' ? (id: string) => layers.find(l => l.id === id)
      : () => undefined,
  }) as unknown as maplibregl.Map;
  addMapLayers(map, { lightMode: true, colorMode: 'default', highlightRoutes: [] });
  return layers.filter(l => l.type === 'line').map(l => l.id);
}

const fadeLayers = Object.entries(ROUTE_LINE_LAYER_FADE).filter(([, kind]) => kind === 'selected-route-fade').map(([id]) => id);

describe('every route line layer takes the one selected-route fade (CIV-3837)', () => {
  it('lists every line layer the map draws, and nothing it no longer draws', () => {
    const ids = lineLayerIds();
    expect(ids.length).toBeGreaterThan(10);
    expect(ids.filter(id => !(id in ROUTE_LINE_LAYER_FADE)), 'line layers missing from ROUTE_LINE_LAYER_FADE').toEqual([]);
    expect(Object.keys(ROUTE_LINE_LAYER_FADE).filter(id => !ids.includes(id)), 'listed layers the map no longer draws').toEqual([]);
  });

  it('paints every fading layer from selectedRouteFade', () => {
    // Each painter is built on selectedRouteFade in routeStyle.ts, and covers exactly these layers.
    const painted = new Set<string>([...ROUTE_LAYER_IDS, ...LIVE_CONTEXT_LAYER_IDS, ...RESEARCH_OVERLAY_LAYERS.map(l => l.id), 'history-routes-layer']);
    expect([...painted].sort()).toEqual([...fadeLayers].sort());
    const style = read('src/components/Interval/map/routeStyle.ts');
    for (const painter of ['setRouteLayerFade', 'liveContextPaint', 'researchOverlayPaint']) {
      const body = style.slice(style.indexOf(`export function ${painter}(`));
      expect(body.slice(0, body.indexOf('\n}\n')), `${painter} uses selectedRouteFade`).toContain('selectedRouteFade(');
    }
    const styling = read('src/components/Interval/map/useRouteStyling.ts');
    for (const painter of ['setRouteLayerFade(', 'liveContextPaint(', 'researchOverlayPaint(']) expect(styling).toContain(painter);
    // History's routes drawn on their own shape.
    expect(styling).toMatch(/= selectedRouteFade\(ownShapeMatch\);\s*map\.setPaintProperty\('history-routes-layer', 'line-opacity', ownShapeFade\.opacity[^;]*;\s*setLineWidth\(map, 'history-routes-layer', ownShapeFade\.width/);
  });

  it('builds the fade nowhere else: its parts are used only inside routeStyle.ts', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
      return /\.tsx?$/.test(n) ? [relative(ROOT, p)] : [];
    });
    const ALLOWED: Record<string, string> = {
      'src/components/Interval/map/routeStyle.ts': 'selectedRouteFade itself',
      'shared/colors.ts': "defines the main route layers' zoom-gated opacity",
    };
    const offenders = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'shared'))]
      .filter(f => !(f in ALLOWED) && /\b(buildFocusedRouteLineOpacityExpression|focusedRouteLineWidth)\b/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});

// CIV-3824 (#2117, Ryan: "I dont know if studio doesnt use the same fading either in light mode"): Studio with TTC
// remembered and 510 open kept every TTC line at full strength (its agency focus came first), and History's route left
// the section colours unfaded. Every page's pick goes through one match, used by the route lines and the section colours.
describe('Studio and History pick out their route with the same fade (CIV-3824)', () => {
  const none = { historyOverlay: null, focusAgencySlugs: null, focusRoutes: null, selectedRoute: null, hoveredSearchRoute: null, onDemandFocus: null };

  it("Studio: a picked route fades the rest, even with Studio's agency remembered", () => {
    const studio = { ...none, focusAgencySlugs: ['ttc'], selectedRoute: 'ttc::510' };
    expect(selectedRouteFadeMatch(studio)).toEqual(routeKeyMatchExpression('ttc::510'));
    expect(studioAgencyFocus(studio)).toBe(false);
    // With no route picked, the remembered agency stands out as before (#1744).
    expect(selectedRouteFadeMatch({ ...none, focusAgencySlugs: ['ttc'] })).toBeNull();
    expect(studioAgencyFocus({ ...none, focusAgencySlugs: ['ttc'] })).toBe(true);
  });

  it("History: its route is the fade's pick; its open agency alone picks no route", () => {
    const match = selectedRouteFadeMatch({ ...none, historyOverlay: { slug: 'ttc', routeShortName: '510' } });
    expect(JSON.stringify(match)).toContain('"510"');
    expect(JSON.stringify(match)).toContain('"ttc"');
    expect(selectedRouteFadeMatch({ ...none, historyOverlay: { slug: 'ttc', routeShortName: '' } })).toBeNull();
  });

  it('the route lines and the section colours fade by that one match', () => {
    const styling = read('src/components/Interval/map/useRouteStyling.ts');
    expect(styling).toContain('selectedRouteFadeMatch(fadeState)');
    const fades = [...styling.matchAll(/setRouteLayerFade\(map, ([^,]+),/g)].map(m => m[1]);
    expect(fades.length).toBeGreaterThanOrEqual(4);
    expect(fades.filter(arg => arg !== 'fadeMatch'), 'every setRouteLayerFade takes fadeMatch').toEqual([]);
    expect(styling).toMatch(/'route-segments-layer', 'line-opacity', \(fadeMatch\s*\? selectionFadeOverlayOpacity\(fadeMatch\)/);
    expect(styling).toContain("'route-segments-layer', 'line-opacity', hoveredRowOverlayOpacity(branchMatch, routeMatch)");
    // CIV-6693: the agency focus's one rule (routeHitFilter.ts), which the click target reads too.
    expect(styling).toContain('} else if (agencyFocusShown(fadeState)) {');
  });
});
