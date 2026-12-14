import { describe, expect, it } from 'vitest';
import { headwayAtTargetStops } from './liveHeadwayAtStops';

const every = (from: number, to: number, gap: number) => Array.from({ length: Math.ceil((to - from) / gap) }, (_, i) => from + i * gap);
const MIDDAY: [number, number] = [9 * 60, 15 * 60];

// CIV-5729: HSR 01 at midday, as its GTFS ran on 2026-12-15. Eastgate Terminal (both branches) every 6; the GO Centre
// branch stops Live watches (John at Jackson, James at Jackson, Hamilton GO Centre) every 12. The card's best stretch
// reads 6; Live's stops read 12.
describe('a Live route\'s headway is read at its target stops (CIV-5729)', () => {
  it('HSR 01 reads 12, not the shared stretch\'s 6', () => {
    const d = [
      { direction: '0', stop: '355415', minutes: every(540, 900, 12) },
      { direction: '0', stop: '1790', minutes: every(542, 900, 12) },
      { direction: '0', stop: '1403', minutes: every(560, 900, 6) },
      { direction: '1', stop: '1403', minutes: every(540, 900, 6) },
      { direction: '1', stop: '1771', minutes: every(577, 900, 12) },
      { direction: '1', stop: '355415', minutes: every(579, 900, 12) },
    ];
    expect(headwayAtTargetStops(d, ...MIDDAY)).toBe(12);
  });
  it('has no figure where no target stop has three departures in the window (a rush-hour-only route at midday)', () => {
    expect(headwayAtTargetStops([{ direction: '0', stop: 'a', minutes: [600, 700, 960] }], ...MIDDAY)).toBeNull();
    expect(headwayAtTargetStops([{ direction: '0', stop: 'a', minutes: [400, 415, 430, 445] }], 6 * 60, 9 * 60)).toBe(15);
  });
  it('counts only departures inside the window', () => {
    expect(headwayAtTargetStops([{ direction: '0', stop: 'a', minutes: [500, 530, ...every(540, 900, 10), 905] }], ...MIDDAY)).toBe(10);
  });
});
