import { describe, expect, it } from 'vitest';
import { keepUniqueStopShapesEnabled, withUniqueStopShapes } from '../uniqueStopShapes';

// CIV-4727: Calgary MAX Purple direction 1 (GTFS 2026-12-16): the main shape East Hills SQ -> 1st Street SW (53 trips) and
// a 4-trip Chestermere origin leg (shape 3070074) over two Invermere Dr stops the main shape never serves.
const stops: Record<string, string[]> = {
  main: ['eastHills', 'a', 'b', 'c', 'firstSt'],
  chestermere: ['windermere', 'invermere1', 'invermere2', 'eastHills'],
  shortTurn: ['a', 'b', 'c'],
};
const counts = new Map([['main', 53], ['chestermere', 4], ['shortTurn', 12]]);
const of = (sid: string) => stops[sid] ?? [];
const has = (sid: string) => sid in stops;

describe('withUniqueStopShapes (CIV-4727)', () => {
  it('is on by default; off (=0) returns the kept set as is', () => {
    expect(keepUniqueStopShapesEnabled(undefined)).toBe(true);
    expect(keepUniqueStopShapesEnabled('0')).toBe(false);
    const kept = new Set(['main']);
    expect(withUniqueStopShapes(kept, counts, of, has, false)).toBe(kept);
  });
  it('keeps the Chestermere leg (stops no kept shape serves) and never a plain short turn', () => {
    const added = new Set<string>();
    expect([...withUniqueStopShapes(new Set(['main']), counts, of, has, true, added)].sort()).toEqual(['chestermere', 'main']);
    expect([...added]).toEqual(['chestermere']);
  });
  it('needs at least 2 stops no kept shape serves: one odd stop (a platform or detour stop) is not enough', () => {
    const oneOdd: Record<string, string[]> = { main: ['a', 'b', 'c', 'd'], variant: ['a', 'b', 'x', 'd'] };
    const n = new Map([['main', 40], ['variant', 10]]);
    expect([...withUniqueStopShapes(new Set(['main']), n, sid => oneOdd[sid] ?? [], sid => sid in oneOdd, true)]).toEqual(['main']);
  });
  it('needs at least 3 trips', () => {
    const few = new Map([['main', 53], ['chestermere', 2]]);
    expect([...withUniqueStopShapes(new Set(['main']), few, of, has, true)]).toEqual(['main']);
  });
});
