// CIV-6452: the dry-run compare prints a stop card row as the card shows it, so a compare read matches the screen.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stopRowWords } from '../../../shared/stopRowText';
import { cardRow } from '../stopCardDiffs';

describe('a compare row reads as the card shows it', () => {
  it('a row with a number never carries trip words or "Irregular" beside it (BART Yellow, weekday late: "every 20")', () => {
    expect(cardRow({ tripsText: 'Irregular' }, 20, 'late')).toEqual({ figure: 20, words: '' });
    expect(cardRow({ tripsText: '4 trips from 11 PM–2 AM', rangeLow: 12 }, 20, 'late')).toEqual({ figure: 20, words: 'from 12' });
  });
  it('a shared stretch is never added to a row (Bee-Line 60 at 351: once, not twice)', () => {
    const row = cardRow({ periodText: 'every 30 min from 7:36 AM', tripsText: 'Irregular', sharedEdge: { text: 'every 30 min from 7:36 AM', every: 30 } }, null, 'amPeak');
    expect(row).toEqual({ figure: null, words: 'every 30 min from 7:36 AM' });
  });
  it('a row with no number reads its trips, or Irregular where it has none by hour', () => {
    expect(cardRow({ tripsText: '2 trips from 7–9 AM' }, null, 'amPeak')).toEqual({ figure: null, words: '2 trips from 7–9 AM' });
    expect(cardRow({}, null, 'amPeak')).toEqual({ figure: null, words: 'Irregular' });
  });
  it('the card and the compare read one function', () => {
    expect(stopRowWords({ hw: 20, tripsText: 'Irregular' }, 'late')).toEqual({ limited: false, label: undefined });
    const card = readFileSync(resolve(__dirname, '../../../src/components/Interval/panels/StopRouteGroup.tsx'), 'utf8');
    expect(card).toMatch(/limitedLabel=\{stopRowWords\(item, period\)\.label\}/);
  });
  it('prints a range whose buses come unevenly with its low end, not its longest wait alone (CIV-7566, Brampton 1)', () => {
    expect(cardRow({ uneven: { low: 26 } }, 44, 'amPeak')).toEqual({ figure: 44, words: 'from 26' });
    expect(cardRow({ uneven: 'no number', tripsText: '3 trips from 6–9 AM' }, null, 'amPeak').words).toBe('3 trips from 6–9 AM');
  });
});
