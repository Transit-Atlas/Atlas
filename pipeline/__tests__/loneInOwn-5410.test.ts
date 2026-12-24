// CIV-5410: a lone trip counted once at a stop. Its own count sometimes already holds it, sometimes doesn't.
import { describe, expect, it } from 'vitest';
import { keptRowWords } from '../../shared/keptRowWords.js';
import { loneInOwnTimes } from '../stopDataPublish.js';

const plain = (t: string) => t.replace(/⁠/g, '').replace(/[  ]/g, ' ');

describe('a lone trip is counted once at a stop (CIV-5410)', () => {
  it('lists only the lone trips the row\'s own times hold, at stops with a count', () => {
    const own = new Map([['A', [506, 600]], ['B', [600]]]);
    expect(loneInOwnTimes({ A: [506], B: [506], C: [506] }, ['A', 'B'], own)).toEqual({ A: [506] });
    expect(loneInOwnTimes({ B: [506] }, ['A', 'B'], own)).toBeNull();
    expect(loneInOwnTimes(undefined, ['A'], own)).toBeNull();
  });

  const row = { departuresByHour: { 7: 1 } } as never;
  it('RIPTA 75\'s 8:26 trip, already in the stop\'s 2, isn\'t added again; one that isn\'t there is', () => {
    expect(plain(keptRowWords(row, 'amPeak', 'none', undefined, [506], 2, [506]))).toMatch(/^2 trips/);
    expect(plain(keptRowWords(row, 'amPeak', 'none', undefined, [506], 1))).toMatch(/^2 trips/);
  });
  it('the same with the stop-edges file\'s count', () => {
    expect(plain(keptRowWords(row, 'amPeak', 'none', [430, 506, 2], [506], undefined, [506]))).toMatch(/^2 trips/);
    expect(plain(keptRowWords(row, 'amPeak', 'none', [430, 430, 1], [506]))).toMatch(/^2 trips/);
  });
  it('a stop whose only bus then is the lone trip, held in its count, reads 1 trip', () => {
    expect(plain(keptRowWords(row, 'amPeak', 'none', undefined, [506], 1, [506]))).toMatch(/^1 trip /);
  });
});
