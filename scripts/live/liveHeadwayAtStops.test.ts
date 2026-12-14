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
    expect(headwayAtTargetStops([{ direction: '0', stop: 'a', minutes: every(360, 540, 15) }], 6 * 60, 9 * 60)).toBe(15);
  });
  it('counts only departures inside the window', () => {
    expect(headwayAtTargetStops([{ direction: '0', stop: 'a', minutes: [500, 530, ...every(540, 900, 10), 905] }], ...MIDDAY)).toBe(10);
  });
  // CIV-5744: MiWay 126 on 2026-12-15: every 14 min until about 10:30 AM, a 4-hour break, then the PM peak. Nine
  // departures in midday's window is not a midday service; its AM peak, every 14, is the figure.
  it('a few departures bunched at one end of the window give no figure for it (MiWay 126)', () => {
    const d = [{ direction: '0', stop: '0490', minutes: [...every(400, 630, 14), ...every(900, 1140, 14)] }];
    expect(headwayAtTargetStops(d, ...MIDDAY)).toBeNull();
    expect(headwayAtTargetStops(d, 6 * 60, 9 * 60)).toBe(14);
  });
  // CIV-5741, CIV-5742: a branch stop few trips reach reads its own long gap, so the target stops are the trunk ones.
  it('a rarely served stop reads its own long gap (why DRT 905 left its Uxbridge branch stops)', () => {
    expect(headwayAtTargetStops([{ direction: '0', stop: '2733', minutes: every(540, 900, 90) }], ...MIDDAY)).toBe(90);
    expect(headwayAtTargetStops([{ direction: '0', stop: '2576', minutes: every(540, 900, 15) }], ...MIDDAY)).toBe(15);
  });
  // CIV-5743: MiWay 135 on 2026-12-15: three midday trips. Two of its six stops read every 170 from them while the others
  // see them bunched; under half the stops have a midday service, so it has no midday figure.
  it('needs a figure at half the stops the route serves (MiWay 135)', () => {
    const sparse = (stop: string) => ({ direction: '0', stop, minutes: [400, 415, 430, 445, 460, 475, 560, 730, 899] });
    const bunched = (stop: string) => ({ direction: '1', stop, minutes: [400, 415, 430, 445, 460, 475, 545, 560, 575] });
    expect(headwayAtTargetStops([sparse('4553'), bunched('2048'), bunched('9059'), bunched('1068')], ...MIDDAY)).toBeNull();
    expect(headwayAtTargetStops([sparse('4553'), sparse('9059'), bunched('2048')], ...MIDDAY)).toBe(170);
  });
});
