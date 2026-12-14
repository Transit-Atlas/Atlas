// CIV-5405: the stand-in until / from (rowSubstituteEdge) is words for a row that has a figure. The dry run showed it beside rows
// with none: AVTA 785 weekday evening "Irregular · every 23 min until 7:58 PM", CATA 08 Sunday AM peak "2 trips from 8–9 AM ·
// every 30 min from 7:51 AM". A row with no cadence gets no "every N min".
import { describe, expect, it } from 'vitest';
import { substituteEdgeText } from '../stopEdgeWords';

const row = { rowSubstituteEdge: { evening: { until: 19 * 60 + 48, every: 30, stop: '3068' } } } as never;

describe('substituteEdgeText (CIV-5405)', () => {
  it('words a row that has a figure: YRT 85 evening reads until 7:48 PM', () => {
    expect(substituteEdgeText(row, 'evening', true)).toMatch(/7:48 PM/);
  });
  it('gives nothing beside a row with no figure (Irregular, or a trip count)', () => {
    expect(substituteEdgeText(row, 'evening', false)).toBeUndefined();
  });
});

import { substituteBesideFigure } from '../stopRoutes';

describe('substituteBesideFigure (CIV-5405)', () => {
  it('is false for a row with no stand-in, or for the whole day', () => {
    expect(substituteBesideFigure({} as never, 'evening')).toBe(false);
    expect(substituteBesideFigure(row, 'all')).toBe(false);
  });
  it('is false for a row whose card reads no figure in the period (no departures: a trip count or Irregular)', () => {
    expect(substituteBesideFigure({ ...(row as object), departuresByHour: { 19: 1, 20: 1 } } as never, 'evening')).toBe(false);
  });
});
