/** CIV-7296 (Strategy, 2026-12-24): a combined figure always comes with the longest real wait between two trips, and its times. */
import { describe, expect, it } from 'vitest';
import { allRoutesReading, combinedReading, combinedWithLongest, longestWaitIn } from './tripData';
import { periodWithHours, PERIOD_MINUTES } from '../shared/config';
import { MCP_ANSWER_NOTES } from './answerNotes';

const together = (byRoute: Record<string, number[]>) => Object.values(byRoute).flat().sort((x, y) => x - y);
const read = (byRoute: Record<string, number[]>, { start, end }: { start: number; end: number }) => combinedWithLongest(together(byRoute), start, end, new Map(Object.entries(byRoute)));

describe('the longest real wait goes with every combined figure (CIV-7296)', () => {
  // Published timetable, week of December 24, 2026.
  it('Tahoe 50 and 51, Saturday 7-11 PM: every 30, and 46 min between the last 50 and the first 51', () => {
    expect(read({ 50: [1102, 1132, 1162, 1192, 1222, 1252], 51: [1298, 1328, 1358, 1388, 1418] }, PERIOD_MINUTES.evening))
      .toMatchObject({ every: 'every 30 min', heldToRoute: '50', longestWaitMinutes: 46, longestWaitBetween: '8:52 PM and 9:38 PM' });
  });
  it('Squamish 1, 2 and 4, weekday 6-9 AM: 50 min, from 6:26 to 7:16 AM', () => {
    expect(read({ 1: [386, 436, 463, 504, 574], 2: [381, 450, 477, 502, 522, 590], 4: [458, 498, 535] }, PERIOD_MINUTES.amPeak))
      .toMatchObject({ every: 'every 14–39 min', heldToRoute: '4', longestWaitMinutes: 50, longestWaitBetween: '6:26 AM and 7:16 AM' });
  });
  const halifax = { 29: [360, 375, 390, 409, 420, 435, 450, 465, 480, 495, 510, 525], 3: [367, 382, 427, 442, 457, 472, 502, 532] };
  it('Halifax 29 keeps its every 15, with the real 19 min beside it', () => {
    const { start, end } = PERIOD_MINUTES.amPeak, r = read(halifax, PERIOD_MINUTES.amPeak);
    expect(r).toMatchObject({ every: 'every 9–15 min', heldToRoute: '29', longestWaitMinutes: 19, longestWaitBetween: '6:30 AM and 6:49 AM' });
    // The figure itself is the one it was without the longest wait.
    const { longestWaitMinutes: _m, longestWaitBetween: _b, ...figure } = r as unknown as Record<string, unknown>;
    expect(figure).toEqual(combinedReading(together(halifax), start, end, new Map(Object.entries(halifax))));
  });
  it('leaves out the waits before the first trip and after the last, and to the first bus after those hours unless the words name it', () => {
    const { start, end } = PERIOD_MINUTES.amPeak;
    expect(combinedWithLongest([start + 60, start + 70, start + 85], start, end)).toMatchObject({ longestWaitMinutes: 15 });
    expect(combinedWithLongest([start + 60, start + 70, start + 85, end], start, end)).toMatchObject({ every: 'uneven: waits up to 95 min', longestWaitMinutes: 95, longestWaitBetween: '7:25 AM and 9 AM' });
    expect(combinedWithLongest([start + 60, end], start, end)).not.toHaveProperty('longestWaitMinutes');
  });
  it('is never shorter than a wait the words name: TTC 8693, Saturday overnight, "waits up to 85 min" (Strategy, December 27)', () => {
    const { start, end } = PERIOD_MINUTES.overnight;
    // Every 30 min to 4:35, then the 6 AM bus: a wait of 85, too short for the night rule.
    expect(read({ 165: [1565, 1625, 1685, 1800], 373: [1595, 1655, 1715] }, { start, end })).toMatchObject({ longestWaitMinutes: 85, longestWaitBetween: '4:35 AM and 6 AM' });
    expect(combinedWithLongest([1565, 1595, 1625, 1655, 1685, 1715, 1800], start, end)).toMatchObject({ every: 'every 30–85 min', longestWaitMinutes: 85 });
    // Over the night limit, it is named as the gap instead.
    const night = combinedWithLongest([1565, 1595, 1625, 1655, 1685, 1800], start, end);
    expect(night).toMatchObject({ every: 'usually every 30 min', nightBreak: MCP_ANSWER_NOTES.nightBreak('4:05 AM', '6 AM') });
    expect(night).not.toHaveProperty('longestWaitMinutes');
  });
  it('gives times after midnight as clock times', () => {
    const { start, end } = PERIOD_MINUTES.overnight;
    expect(combinedWithLongest([start + 3, start + 83, start + 110], start, end)).toMatchObject({ longestWaitMinutes: 80, longestWaitBetween: '2:03 AM and 3:23 AM' });
  });
  it('names a gap that may be the night break, and gives no longest wait: TTC 168, 2:09 and 5:56 AM', () => {
    const night = PERIOD_MINUTES.overnight;
    // Overnight is 26:00-30:00 on the service clock; a window asked for as 2-6 AM is read as 2:00-6:00.
    for (const by of [0, -1440]) expect(longestWaitIn([1569 + by, 1796 + by], night.start + by, night.end + by)).toEqual({ nightBreak: MCP_ANSWER_NOTES.nightBreak('2:09 AM', '5:56 AM') });
    // A real 95-minute wait that touches the night is named too, never left out without a word.
    expect(longestWaitIn([355, 450, 480], 300, 540)).toEqual({ nightBreak: MCP_ANSWER_NOTES.nightBreak('5:55 AM', '7:30 AM') });
    // A gap in the day is a wait however long: KATS 2 and 5.
    expect(longestWaitIn([698, 813], 540, 900)).toEqual({ longestWaitMinutes: 115, longestWaitBetween: '11:38 AM and 1:33 PM' });
    // A route that runs all night keeps its own.
    expect(longestWaitIn([130, 160, 190, 220], night.start, night.end)).toMatchObject({ longestWaitMinutes: 30 });
  });
  it('reads the usual wait from the other gaps beside a night break, and never says waits up to the night itself (Strategy, December 25)', () => {
    const late = { start: 23 * 60, end: 30 * 60 };
    // Every 20 min to 2:20 AM, then from 5:00.
    const steady = read({ 1: [1380, 1420, 1460, 1500, 1540, 1580, 1740, 1780], 2: [1400, 1440, 1480, 1520, 1560, 1760] }, late);
    expect(steady).toMatchObject({ every: 'usually every 20 min', nightBreak: MCP_ANSWER_NOTES.nightBreak('2:20 AM', '5 AM') });
    expect(steady).not.toHaveProperty('longestWaitMinutes');
    // A long wait of the evening's own is not hidden behind the usual one.
    expect(read({ 1: [1380, 1390, 1400, 1450, 1460, 1470, 1740] }, late).every).toBe('7 trips, with waits from 10 to 50 min apart from that gap');
    // Pairs a minute apart every 15 min are not every 1.
    const pairs = Array.from({ length: 6 }, (_, i) => 1440 + i * 15);
    expect(read({ 1: [...pairs, 1740], 2: pairs.map(t => t + 1) }, { start: 1440, end: 1800 }).every).toBe('usually every 7 min');
    // Midnight to noon: the 110 min from 5:50 to 7:40 AM is a wait too, not a second night.
    const noon = read({ 1: [0, 10, 20, 30, 40, 50, 60, 350, 460, 470, 480, 490, 500, 510, 520, 530, 540] }, { start: 0, end: 720 });
    expect(noon).toMatchObject({ every: '17 trips, with waits from 10 to 110 min apart from that gap', nightBreak: MCP_ANSWER_NOTES.nightBreak('1 AM', '5:50 AM') });
    expect(read({ 1: [1569], 2: [1796] }, PERIOD_MINUTES.overnight).every).toBe('too few trips for a regular frequency');
  });
  it('is in a stop\'s every-route reading, not in one route\'s own', () => {
    const stop = { towards: ['East'], starts: together(halifax), byRoute: new Map(Object.entries(halifax)) };
    const am = periodWithHours('amPeak'), all = allRoutesReading([stop]), one = allRoutesReading([stop], true);
    expect(all.stops[0].periods[am]).toMatchObject({ longestWaitMinutes: 19 });
    expect(all.stops[0].periods[am]).not.toHaveProperty('longestWaitBetween');
    expect(all.rule).toContain(MCP_ANSWER_NOTES.longestWait);
    expect(one.stops[0].periods[am]).not.toHaveProperty('longestWaitMinutes');
    expect(one.rule).not.toContain(MCP_ANSWER_NOTES.longestWait);
  });
  it('Brockton 1 and 12, Sunday 7-11 PM: the 60 min from 9:29 PM, and a note that never calls the held figure route 12\'s own', () => {
    const r = read({ 12: [1169, 1199, 1229, 1289, 1349], 1: [1178, 1238] }, PERIOD_MINUTES.evening);
    expect(r).toMatchObject({ longestWaitMinutes: 60, longestWaitBetween: '9:29 PM and 10:29 PM' });
    expect(MCP_ANSWER_NOTES.combinedHeldToRoute('12')).not.toMatch(/own/);
  });
  it('says the longest wait is real and never that adding routes can\'t lengthen one', () => {
    expect(MCP_ANSWER_NOTES.combinedHeldToRoute('50')).toBe("The usual wait is held to route 50, because the routes read together came out slower than 50 alone. The longest wait is the real one between two trips here: give both, and never say adding routes can't lengthen a wait.");
  });
});
