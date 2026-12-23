// CIV-7012 (Atlas-Internal#1890): the whole route's breaks come from when its trips start, as each direction's do. SunLine 5 on weekdays read
// "11 AM–2:47 PM", times at a stop along the line; no trip starts either way from 10:10 AM to 2:10 PM.
import { describe, expect, it } from 'vitest';
import { timetableBreaks } from './atlasData/cardLines';

const at = (list: string) => list.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });

describe('timetableBreaks', () => {
  it('SunLine 5: both directions stop at 10:10 AM and start again at 2:10 PM', () => {
    const north = at('7:10 8:10 9:10 10:10 14:10 15:10 16:10 17:10 18:10'), south = at('6:10 7:10 8:10 9:10 10:10 14:10 15:10 16:10 17:10 18:10');
    expect(timetableBreaks([north, south], north[0])).toEqual(['10:10 AM–2:10 PM']);
    expect(timetableBreaks([north], north[0])).toEqual(['10:10 AM–2:10 PM']);
  });
  it('Halifax 10A: from the last start either way to the next one either way', () => {
    expect(timetableBreaks([at('8:20 8:40 9:00 14:00 14:19'), at('8:15 8:35 8:55 9:15 14:20 14:35')], 495)).toEqual(['9:15 AM–2 PM']);
  });
  it('gives no route break where the directions only overlap for a few minutes, or one of them keeps running', () => {
    expect(timetableBreaks([at('7:00 8:00 11:10 12:00'), at('7:30 8:30 9:30 10:50 14:00')], 420)).toEqual([]);
    expect(timetableBreaks([at('6:00 7:00 8:00'), at('15:50 16:20 17:20')], 360)).toEqual([]);
  });
  it('counts a short trip that starts partway along', () => {
    expect(timetableBreaks([at('7:00 8:00 12:00 14:00'), at('7:30 8:30 14:30')], 420)).toEqual(['8:30 AM–12 PM', '12 PM–2 PM']);
  });
  it('leaves the rows\' breaks where a direction has no starts in the timetable', () => {
    expect(timetableBreaks([at('7:00 12:00'), []], 420)).toBeNull();
    expect(timetableBreaks([], null)).toBeNull();
  });
});
