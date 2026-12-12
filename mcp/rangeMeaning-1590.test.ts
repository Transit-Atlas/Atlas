/**
 * Transit-Atlas/Atlas-Internal#1590 (CIV-5159) and #1589 (CIV-5158): route_frequency's range "meaning" called the top of a
 * range "the quietest part" of the route, when it was the other direction (Brampton 501 Zum Queen AM peak, OC Transpo 7
 * evening) or one branch's line after a time (TTC 29 Saturday Late's 31, "from Dufferin Gate Loop to Wilson" after
 * 12:47 AM). CIV-5058 fixed the same words once; this guard keeps them from coming back.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rangeWhereIn } from './atlasData/figures';
import { readPins } from './gate/gateFiles';

const dir = (direction: string | null, ...lines: Array<[string, string]>) => ({ direction, lines: lines.map(([label, value]) => ({ label, value })) });

describe('a range names where its figures come from (#1590, #1589)', () => {
  it('a spread between the two directions says so', () => {
    const zum = [dir(null, ['ZUM QUEEN EASTBOUND', 'every 6 min']), dir(null, ['ZUM QUEEN WESTBOUND', 'every 12 min'])];
    expect(rangeWhereIn(zum, 6, 12)).toBe('every 6 min one way (the card\'s "ZUM QUEEN EASTBOUND" line), every 12 min the other way (the card\'s "ZUM QUEEN WESTBOUND" line): the range is between the two directions, not parts of the route');
    expect(rangeWhereIn([dir('Eastbound', ['to St-Laurent', 'every 23 min']), dir('Westbound', ['to Carleton', 'every 28 min'])], 23, 28)).toMatch(/^every 23 min one way \(Eastbound\), every 28 min the other way \(Westbound\)/);
  });

  it("a top in one line's later figure names that line and its words", () => {
    const ttc29 = [
      dir('Southbound', ['Shared stretch', 'every 9 min'], ["29C · to Exhibition (Princes' Gates)", 'every 16 min']),
      dir('Northbound', ['Shared stretch', 'every 8 min'], ['from Dufferin Gate Loop to Wilson', 'every 16 min until 12:47 AM, then every 31 min']),
    ];
    expect(rangeWhereIn(ttc29, 8, 31)).toBe('every 8 min to every 31 min across the card\'s lines: 31 is the card\'s "from Dufferin Gate Loop to Wilson" line (Northbound), only where it reads "every 16 min until 12:47 AM, then every 31 min"');
  });

  it('a top it cannot place names no part of the route', () => {
    expect(rangeWhereIn([dir(null, ['a', 'every 5 min'], ['b', 'every 16 min'], ['c', 'every 16 min'])], 5, 16)).toBe("every 5 min to every 16 min across the card's lines (cardLines gives each line's own figure)");
    expect(rangeWhereIn([], 5, 16)).not.toMatch(/quietest|busiest/);
  });

  it('guard: no MCP answer calls a range\'s top "the quietest part" again (CIV-5058, #1590)', () => {
    const code = readFileSync(join(import.meta.dirname, 'atlasData/figures.ts'), 'utf8').split('\n').filter(l => !/^\s*(\*|\/\/|\/\*\*)/.test(l)).join('\n');
    expect(code).not.toMatch(/quietest/);
    expect(readPins().filter(p => /on the quietest part/.test(p.text)).map(p => p.id)).toEqual([]);
  });
});
