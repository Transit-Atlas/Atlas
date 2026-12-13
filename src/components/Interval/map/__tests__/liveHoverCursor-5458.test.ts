/**
 * CIV-5458: Ryan on Live: "when I move my mouse over a route the mouse pointer doesn't change from the hand to something
 * else". Live's vehicle-tip hover ran after the main map's and cleared the pointer whenever no vehicle was under the
 * mouse. Every hover handler on the map now sets the cursor through mapCursorAt, the main map's one rule.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapCursorAt } from '../mapHitTargets';

const fakeMap = (hits: Record<string, number>) => ({
  getLayer: (id: string) => (id in hits ? ({ id } as never) : undefined),
  queryRenderedFeatures: (_: unknown, o?: { layers?: string[] }) => (o?.layers ?? []).flatMap(l => Array.from({ length: hits[l] ?? 0 }, () => ({}) as never)),
}) as never;

const dir = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(dir, f), 'utf8');

describe('the map hover cursor is one rule (CIV-5458)', () => {
  it('pointer over a Live route line, a stop or a route; the hand over empty map', () => {
    expect(mapCursorAt(fakeMap({ 'live-context-routes-layer': 1 }), { x: 5, y: 5 })).toBe('pointer');
    expect(mapCursorAt(fakeMap({ 'stops-layer': 1 }), { x: 5, y: 5 })).toBe('pointer');
    expect(mapCursorAt(fakeMap({ 'routes-hit-layer': 1 }), { x: 5, y: 5 })).toBe('pointer');
    expect(mapCursorAt(fakeMap({ 'routes-hit-layer': 0 }), { x: 5, y: 5 })).toBe('');
  });

  it("Live's vehicle hover hands the cursor back to the map's rule, never a bare clear, while the mouse is on the map", () => {
    const src = read('useLiveVehiclesLayer.ts');
    expect(src).toMatch(/style\.cursor = point \? mapCursorAt\(map, point\) : ''/);
    expect(src).not.toMatch(/style\.cursor === 'pointer'\) map\.getCanvas\(\)\.style\.cursor = ''/);
    expect(src).toMatch(/hide\(e\.point\)/);
  });

  it('the main map reads the same rule, and no map hover keeps its own copy of it', () => {
    expect(read('useMapClick.ts')).toMatch(/style\.cursor = mapCursorAt\(map, e\.point\)/);
    for (const f of ['useMapClick.ts', 'useLiveVehiclesLayer.ts']) expect(read(f)).not.toMatch(/topMapHit\([^)]*\) \? 'pointer'/);
  });
});
