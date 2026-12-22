/**
 * CIV-6693 (Atlas-Internal#2004): in History's year view many drawn lines took no click. Lines on their year's own shape had
 * no click target at all (none of the TTC's 167 in 2016), and today's lines kept today's zoom and frequency gate on the
 * target while being drawn without it (174 of the TTC's 209 overnight).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { addMapLayers } from '../mapLayers';
import { MAP_HIT_PRIORITY } from '../mapHitTargets';
import { ROUTE_LINE_LAYER_FADE } from '../routeStyle';
import { agencyFocusShown, routeHitFilter } from '../routeHitFilter';
import type { SelectedRouteFadeState } from '../selectedRouteFadeMatch';

const NONE: SelectedRouteFadeState = { historyOverlay: null, selectedRoute: null, hoveredSearchRoute: null, onDemandFocus: null };
const history = (routeShortName = ''): SelectedRouteFadeState => ({ ...NONE, historyOverlay: { slug: 'ttc', routeShortName } });
const all = ['has', 'agencySlug'];
/** Whether a click at this zoom reaches a route whose headway today is `hw` (99999: no service in the period). */
const clickable = (state: SelectedRouteFadeState, hw: number, zoom: number, routeShortName = '102', routeFilter: unknown = all) =>
  featureFilter(routeHitFilter(routeFilter, ['get', 'hw'], state) as never, {} as never).filter({ zoom } as never, { properties: { agencySlug: 'ttc', routeShortName, hw } } as never);

describe('the click target follows what is drawn (CIV-6693)', () => {
  it("History's year view: a line with no service today, or infrequent at a low zoom, takes the click", () => {
    expect(clickable(history(), 99999, 10)).toBe(true);
    expect(clickable(history(), 60, 6)).toBe(true);
    // Still only the lines the year draws.
    expect(clickable(history(), 99999, 10, '102', ['==', ['get', 'routeShortName'], '1'])).toBe(false);
  });
  it('with a History route picked, that route takes the click and the rest follow the gate they are drawn by', () => {
    expect(clickable(history('102'), 99999, 10)).toBe(true);
    expect(clickable(history('102'), 99999, 10, '39')).toBe(false);
    expect(clickable(history('102'), 5, 10, '39')).toBe(true);
  });
  it('the main map keeps its gate: no invisible target over a route with no service (GO 37 at midday)', () => {
    expect(clickable(NONE, 99999, 10)).toBe(false);
    expect(clickable({ ...NONE, selectedRoute: 'ttc::39' }, 99999, 10)).toBe(false);
    expect(clickable(NONE, 5, 10)).toBe(true);
  });
  it('an agency focus is shown for an open History agency with no route picked, and never on the plain map', () => {
    expect([agencyFocusShown(history()), agencyFocusShown(history('102')), agencyFocusShown(NONE)]).toEqual([true, false, false]);
    expect(agencyFocusShown({ ...NONE, focusAgencySlugs: ['ttc'] })).toBe(true);
  });
});

describe('guard: every drawn route line has a click target', () => {
  const layers: { id: string; type: string; source?: string }[] = [];
  addMapLayers(new Proxy({}, {
    get: (_t, name) => name === 'addLayer' ? (l: typeof layers[number]) => { layers.push(l); }
      : name === 'getLayer' ? (id: string) => layers.find(l => l.id === id) : () => undefined,
  }) as unknown as maplibregl.Map, { lightMode: true, colorMode: 'default', highlightRoutes: [] });
  const targets = MAP_HIT_PRIORITY.find(r => r.kind === 'route')!.layers as readonly string[];

  it('each line layer that fades behind a pick shares its source with a layer clicks read', () => {
    const clicked = new Set(layers.filter(l => targets.includes(l.id)).map(l => l.source));
    const drawn = layers.filter(l => ROUTE_LINE_LAYER_FADE[l.id] === 'selected-route-fade');
    expect(drawn.length).toBeGreaterThan(5);
    expect(drawn.filter(l => !clicked.has(l.source)).map(l => l.id)).toEqual([]);
  });
  it('every click-target layer is one clicks read', () => {
    expect(Object.entries(ROUTE_LINE_LAYER_FADE).filter(([, kind]) => kind === 'click-target').map(([id]) => id).filter(id => !targets.includes(id))).toEqual([]);
  });
  it('the paint and the click target read one rule for when the gate is off, and the gate is applied to clicks in one place', () => {
    const styling = readFileSync(join(import.meta.dirname, '../useRouteStyling.ts'), 'utf8');
    expect(styling).toContain('} else if (agencyFocusShown(fadeState)) {');
    expect(styling).toContain('routeHitFilter(routeFilter, gateHeadwayExpr, fadeState)');
    expect(styling).not.toContain('buildZoomHeadwayGateExpression');
  });
});
