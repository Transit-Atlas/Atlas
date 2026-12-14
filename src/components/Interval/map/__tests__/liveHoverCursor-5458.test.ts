/**
 * CIV-5458: Ryan on Live: "when I move my mouse over a route the mouse pointer doesn't change from the hand to something
 * else". Live's vehicle-tip hover ran after the main map's and cleared the pointer whenever no vehicle was under the
 * mouse. CIV-5734 replaced the copies with one cursor per map (mapPointer.ts); mapPointerGuard-5734 guards that.
 */
import { describe, expect, it } from 'vitest';
import { mapCursorAt } from '../mapHitTargets';

const fakeMap = (hits: Record<string, number>) => ({
  getLayer: (id: string) => (id in hits ? ({ id } as never) : undefined),
  queryRenderedFeatures: (_: unknown, o?: { layers?: string[] }) => (o?.layers ?? []).flatMap(l => Array.from({ length: hits[l] ?? 0 }, () => ({}) as never)),
}) as never;

describe('the main map hover rule (CIV-5458)', () => {
  it('pointer over a Live route line, a stop or a route; the hand over empty map', () => {
    expect(mapCursorAt(fakeMap({ 'live-context-routes-layer': 1 }), { x: 5, y: 5 })).toBe('pointer');
    expect(mapCursorAt(fakeMap({ 'stops-layer': 1 }), { x: 5, y: 5 })).toBe('pointer');
    expect(mapCursorAt(fakeMap({ 'routes-hit-layer': 1 }), { x: 5, y: 5 })).toBe('pointer');
    expect(mapCursorAt(fakeMap({ 'routes-hit-layer': 0 }), { x: 5, y: 5 })).toBe('');
  });
});
