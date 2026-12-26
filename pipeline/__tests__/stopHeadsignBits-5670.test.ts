import { describe, expect, it } from 'vitest';
import { buildStopHeadsignBits, stopHeadsignBitsOf } from '../stopHeadsignBits';
import { stopRoutePeriodBit } from '../../shared/stopRoutePeriods';

// CIV-5670 (Ryan picked 1, "1 and next"): a stop records where each route's trips leave it for, by period, so an
// "Irregular" row can name them. MiWay 307 at Kipling: one 7:12 AM weekday trip to "School".
describe('each stop\'s destinations per route and period (CIV-5670)', () => {
  const v = (stopId: string, minutes: number, seq: number, extra: object = {}) => ({ stopId, minutes, seq, ...extra });
  const visits = new Map([['307::0::Weekday', new Map([
    ['t1', [v('9062', 432, 1), v('A', 440, 2), v('B', 450, 3, { final: true })]],
    ['t2', [v('A', 1000, 1), v('B', 1010, 2, { final: true })]],
  ])]]);
  const heads = new Map([['307::0::Weekday', new Map<string, string | null>([['t1', 'School'], ['t2', 'Kipling']])]]);
  const bits = buildStopHeadsignBits(visits, heads, new Map([['9062', 'KIPLING']]));

  it('names the destination at the stop its trips leave from, in the period they leave', () => {
    expect(stopHeadsignBitsOf(bits, '9062')).toEqual({ '307': { School: stopRoutePeriodBit('Weekday', 'amPeak') } });
    expect(bits.get('A')?.get('307')?.get('School')).toBe(stopRoutePeriodBit('Weekday', 'amPeak'));
    expect(bits.get('A')?.get('307')?.get('Kipling')).toBeGreaterThan(0);
  });

  it('never at a trip\'s last stop, where it leaves for nowhere', () => {
    expect(bits.get('B')).toBeUndefined();
  });

  it('counts at the parent station too', () => {
    expect(stopHeadsignBitsOf(bits, 'KIPLING')).toEqual(stopHeadsignBitsOf(bits, '9062'));
  });
});
