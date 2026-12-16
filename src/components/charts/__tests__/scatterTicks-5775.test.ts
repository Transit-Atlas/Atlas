import { describe, expect, it } from 'vitest';
import { visibleXTicks } from '../ScatterPlot';

// CIV-5775 critic: on a 390 px phone the Testing scatter's "5,000" and "10,000 calls" overlapped.
describe('the scatter plot draws x tick labels that never overlap (CIV-5775)', () => {
  it('drops a label that would run into the one after it, keeping the last', () => {
    const ticks = [
      { x: 60, text: '1,000', end: false },
      { x: 150, text: '2,000', end: false },
      { x: 230, text: '5,000', end: false },
      { x: 270, text: '10,000 calls', end: true },
    ];
    expect(visibleXTicks(ticks)).toEqual([true, true, false, true]);
  });

  it('keeps every label where there is room', () => {
    const ticks = [{ x: 50, text: '100', end: false }, { x: 300, text: '200', end: false }, { x: 600, text: '500 calls', end: true }];
    expect(visibleXTicks(ticks)).toEqual([true, true, true]);
  });
});
