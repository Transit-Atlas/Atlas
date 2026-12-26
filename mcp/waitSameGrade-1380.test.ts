import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodFigure, sameGradeMeaning } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';

// Atlas-Internal#1380 (CIV-4426): TTC 510 Sunday Midday gave waitMinutes 5 beside shown "every 9 min" with no note, because 5 and 9
// share the ≤10 grade, so the whole-grade warning stayed quiet. The meaning now says where the faster figure runs, in the card's words.
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-510-sunday-civ4426.json'), 'utf8')) as { rows: RouteRows['rows'] };
const ttc510 = { key: '510', name: '510', shortName: '510', longName: 'Spadina', mode: 'Streetcar', rows: fx.rows } as RouteRows;

describe('a wait faster than every shown figure, in the same grade, says where (#1380)', () => {
  it('TTC 510 Sunday Midday: waitMinutes 5 beside "every 9 min" names the card lines', () => {
    const f = periodFigure(ttc510, 'midday');
    expect(f.waitMinutes).toBe(5);
    expect(f.shown).toBe('every 9 min');
    expect(f.warning).toBeUndefined();
    expect(f.meaning).toMatch(/^The wait Atlas grades this part of the day by \(every 5 min\) is faster than the "every 9 min" shown, in the same grade: every 5 min to every 9 min across the card's lines/);
  });
  it('says nothing where no card line reads the wait', () => {
    const dirs = [{ direction: null, lines: [{ label: 'to Union', value: 'every 9 min' }] }];
    expect(sameGradeMeaning('every 9 min', 5, dirs)).toEqual({});
  });
});
