// CIV-7012 (Atlas-Internal#1890): the whole route's breaks come from when its trips start, as each direction's do. SunLine 5 on weekdays read
// "11 AM–2:47 PM", times at a stop along the line; no trip starts either way from 10:10 AM to 2:10 PM.
import { describe, expect, it } from 'vitest';
import { breaksInEveryDirection, timetableBreaks } from './atlasData/serviceBreaks';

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
    expect(timetableBreaks([at('7:00 7:30 8:00 12:00 14:00'), at('7:15 7:45 8:15 14:30')], 420)).toEqual(['8:15 AM–12 PM', '12 PM–2 PM']);
    expect(timetableBreaks([at('7:00 7:30 8:00 14:00'), at('7:15 7:45 8:15 14:30')], 420)).toEqual(['8:15 AM–2 PM']);
  });
  it('leaves out a wait that is only the route\'s usual one, reading the parts of the day on either side', () => {
    // AC Transit 19 runs every 65 min; a route every 15 at rush hour and every 70 at midday has no midday break.
    expect(timetableBreaks([Array.from({ length: 16 }, (_, i) => 360 + i * 65)], 360)).toEqual([]);
    expect(timetableBreaks([at('6:00 6:15 6:30 6:45 7:00 7:15 7:30 7:45 8:00 8:15 8:30 8:45 9:55 11:05 12:15 13:25 14:35 15:45 16:00 16:15 16:30 16:45 17:00')], 360)).toEqual([]);
    // The same rush hours with nothing between them do have one.
    expect(timetableBreaks([at('6:00 6:15 6:30 6:45 7:00 7:15 15:45 16:00 16:15 16:30')], 360)).toEqual(['7:15 AM–3:45 PM']);
  });
  it('RTL 161: two long midday waits are breaks, not each other\'s usual wait', () => {
    const west = at('6:34 6:56 7:21 7:41 8:02 8:21 11:48 14:45 15:15 15:35 15:55 16:15 16:35 16:55 17:15 17:35 17:55 18:15 18:35 18:55');
    const east = at('5:56 6:16 6:25 6:58 7:28 7:30 8:00 8:23 8:44 9:01 9:21 12:32 16:04 16:32 16:40 17:13 17:18 17:53 18:13');
    expect(timetableBreaks([west, east], 356)).toEqual(['9:21 AM–11:48 AM', '12:32 PM–2:45 PM']);
  });
  it('MATA 13: a bus every two hours all day has no break, at its ends either', () => {
    expect(timetableBreaks([at('5:15 7:15 9:15 11:15 13:15 15:15 17:15 19:15')], 315)).toEqual([]);
    expect(timetableBreaks([at('10:00 12:00 14:00 16:00')], 600)).toEqual([]);
  });
  it('leaves the rows\' breaks where a direction has no starts in the timetable', () => {
    expect(timetableBreaks([at('7:00 12:00'), []], 420)).toBeNull();
    expect(timetableBreaks([], null)).toBeNull();
  });
});

describe('breaksInEveryDirection', () => {
  it('Metro-North Hudson: the gap before the morning is no route break, as neither direction has it', () => {
    expect(breaksInEveryDirection(['1:50 AM–3:08 AM'], [{ breaks: [] }, { breaks: [] }])).toEqual([]);
  });
  it('keeps one every direction has part of, after midnight too', () => {
    expect(breaksInEveryDirection(['10:10 AM–2:10 PM'], [{ breaks: ['9 AM–2 PM'] }, { breaks: ['10:10 AM–2:20 PM'] }])).toEqual(['10:10 AM–2:10 PM']);
    expect(breaksInEveryDirection(['1:50 AM (after midnight)–3 AM (after midnight)'], [{ breaks: ['1:10 AM (after midnight)–3:40 AM (after midnight)'] }, { breaks: ['1:50 AM (after midnight)–3 AM (after midnight)'] }])).toHaveLength(1);
    expect(breaksInEveryDirection(['10 AM–2 PM'], [{ breaks: ['10 AM–2 PM'] }, { breaks: ['5 PM–7 PM'] }])).toEqual([]);
  });
});
