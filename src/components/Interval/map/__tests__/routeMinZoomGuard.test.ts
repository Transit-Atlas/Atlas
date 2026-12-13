import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTE_DETAIL_MIN_ZOOM } from '../useOverviewHandoff';

/**
 * CIV-4756: every map layer that draws route lines (the PMTiles `routes` source-layer or the `route-segments` source) starts at
 * the one shared ROUTE_DETAIL_MIN_ZOOM (useOverviewHandoff.ts), where the overview hands off to the detail tiles. A number
 * typed in its place would let one map's lines appear or vanish at a different zoom from the others.
 */
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..');
const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
  return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [relative(ROOT, p)] : [];
});
const FILES = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'shared'))];

/** Each `addLayer({ … })` call's text: from the call to the brace that closes its object. */
function layerObjects(text: string): string[] {
  const out: string[] = [];
  for (let at = text.indexOf('addLayer('); at >= 0; at = text.indexOf('addLayer(', at + 1)) {
    const open = text.indexOf('{', at);
    if (open < 0) break;
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}' && --depth === 0) { out.push(text.slice(open, i + 1)); break; }
    }
  }
  return out;
}

describe('route line layers start at ROUTE_DETAIL_MIN_ZOOM (CIV-4756)', () => {
  it('no route line layer types its own minzoom number', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const layer of layerObjects(text)) {
        const drawsRoutes = /'source-layer':\s*'routes'|source:\s*'route-segments'/.test(layer);
        const typed = layer.match(/minzoom:\s*\d+(\.\d+)?/);
        if (drawsRoutes && typed) offenders.push(`${file}: ${typed[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('finds a typed minzoom on a route layer', () => {
    const layers = layerObjects("map.addLayer({ id: 'x', type: 'line', source: 'atlas-pmtiles', 'source-layer': 'routes', minzoom: 8, paint: {} });");
    expect(layers).toHaveLength(1);
    expect(/minzoom:\s*\d/.test(layers[0])).toBe(true);
  });

  it('the shared value is the zoom the route lines have always started at', () => {
    expect(ROUTE_DETAIL_MIN_ZOOM).toBe(8);
  });
});
