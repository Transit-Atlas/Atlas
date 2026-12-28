import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareSides, readSide } from '../audit/compare-dry-runs.js';
import { diffOverlays, loadOverlayFn, OVERLAY_MAXES, OVERLAY_PERIODS, overlayShapes, type OverlayFn } from '../audit/overlayDiffs.js';

// A small fixture: one route row, and a stand-in overlay function that draws the pieces a test gives it, at max 15 midday.
const ROW = { routeId: '20', routeShortName: '20', day: 'Weekday', directionId: 0, headsign: 'Kennedy Plaza', routeBranch: null };
const collection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: ROW, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }] } as GeoJSON.FeatureCollection;
const drawing = (pieces: number[][][]): OverlayFn => ((_layers, period, max) => ({
  segments: period === 'midday' && max === 15 ? pieces.map(coordinates => ({ type: 'Feature', properties: ROW, geometry: { type: 'LineString', coordinates } })) : [],
  partialMatches: [], sharedStretchRoutes: [],
})) as OverlayFn;
const A = [[-71.4, 41.8], [-71.41, 41.81]];
const B = [[-71.42, 41.82], [-71.43, 41.83]];

describe('map overlay changes in the dry-run compare (CIV-4519)', () => {
  it('draws every period by every public max-headway setting', () => {
    const asked: string[] = [];
    overlayShapes(((_l, period, max) => { asked.push(`${period}|${max}`); return { segments: [], partialMatches: [], sharedStretchRoutes: [] }; }) as OverlayFn, 'ripta', collection);
    expect(asked).toHaveLength(OVERLAY_PERIODS.length * OVERLAY_MAXES.length);
    expect(OVERLAY_PERIODS[0]).toBe('all');
  });

  it('keys a row by route, day, direction, headsign and branch, with its pieces\' ends', () => {
    expect([...overlayShapes(drawing([A]), 'ripta', collection)]).toEqual([['midday|15|20 Weekday dir 0 to Kennedy Plaza', '-71.40000,41.80000->-71.41000,41.81000']]);
  });

  it('reports a row whose overlay is drawn, gone or reshaped, and nothing for an unchanged one', () => {
    const shapes = (pieces: number[][][]) => overlayShapes(drawing(pieces), 'ripta', collection);
    expect(diffOverlays('ripta', shapes([A]), shapes([A]))).toEqual([]);
    expect(diffOverlays('ripta', shapes([]), shapes([A])).map(d => d.what)).toEqual(['overlay drawn']);
    expect(diffOverlays('ripta', shapes([A]), shapes([])).map(d => d.what)).toEqual(['overlay gone']);
    const [reshaped] = diffOverlays('ripta', shapes([A]), shapes([A, B]));
    expect(reshaped).toMatchObject({ kind: 'map overlays', slug: 'ripta', what: 'overlay shape', where: '20 Weekday dir 0 to Kennedy Plaza, midday, max 15 min' });
    expect(reshaped.change).toMatch(/^2 pieces: /);
  });

  it('draws each side with its own code, and says so when both use this checkout\'s', () => {
    const root = mkdtempSync(join(tmpdir(), 'ovl-'));
    for (const side of ['base', 'change']) {
      mkdirSync(join(root, side, 'agencies'), { recursive: true });
      writeFileSync(join(root, side, 'agencies', 'ripta.json'), JSON.stringify(collection));
    }
    const base = readSide(join(root, 'base'));
    const change = readSide(join(root, 'change'));
    const own = compareSides(base, change, { base: drawing([A]), change: drawing([A, B]) });
    expect(own.diffs.filter(d => d.kind === 'map overlays').map(d => d.what)).toEqual(['overlay shape']);
    expect(compareSides(base, change, { base: drawing([A]), change: drawing([A]), sameCode: true }).notes.join(' ')).toContain('no --base-src');
    expect(compareSides(base, change).notes.join(' ')).toContain('Map overlays: not compared');
    // CIV-7670: as in the app, each row carries its agency's slug, which a line read by name needs.
    const slugs = new Set<unknown>();
    const asked: OverlayFn = ((layers, period, max) => { for (const f of layers.ripta.features) slugs.add(f.properties?.agencySlug); return drawing([A])(layers, period, max); }) as OverlayFn;
    compareSides(base, change, { base: asked, change: asked });
    expect([...slugs]).toEqual(['ripta']);
  });

  it('loads the real overlay code, which draws nothing for a row with no figures', async () => {
    const real = await loadOverlayFn();
    expect(overlayShapes(real, 'ripta', { type: 'FeatureCollection', features: [] }).size).toBe(0);
  });
});
