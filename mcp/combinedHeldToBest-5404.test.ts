import { describe, expect, it } from 'vitest';
import { allRoutesReading, combinedReading } from './tripData';
import { middleOrAverageWait } from '../shared/segmentStats';
import { periodWithHours } from '../shared/config';

// #1686 (CIV-5404): Halifax Mumford Terminal AM peak read combined "uneven: waits up to 19 min" while route 29 alone
// read "every 15 min". A combined figure is held to the best route's own wait (heldToBestPart).
const r29 = [360, 375, 390, 409, 420, 435, 450, 465, 480, 495, 510, 525];
const r3 = [367, 382, 427, 442, 457, 472, 502, 532];
const merged = [...r29, ...r3].sort((x, y) => x - y);

describe('combined frequency is never worse than one of its routes (#1686)', () => {
  it('without each route, the merged list reads uneven up to 19', () => {
    expect(combinedReading(merged, 360, 540).every).toMatch(/19/);
  });
  it('with each route, its longest wait is route 29\'s every 15, and it says so', () => {
    const r = combinedReading(merged, 360, 540, new Map([['29', r29], ['3', r3]]));
    expect(combinedReading(r29, 360, 540).every).toBe('every 15 min');
    expect(r.every).toBe('every 9–15 min');
    expect(r).toMatchObject({ heldToRoute: '29', departures: 20 });
    expect(r.note).toMatch(/usual wait is held to route 29/);
  });
  it('a combined reading already as good as its best route is unchanged', () => {
    const even = [360, 368, 375, 383, 390, 398, 405, 413, 420, 428, 435, 443, 450, 458, 465, 473, 480, 488, 495, 503, 510, 518, 525, 533];
    const a = even.filter((_, i) => i % 2 === 0), b = even.filter((_, i) => i % 2 === 1);
    expect(combinedReading(even, 360, 540, new Map([['A', a], ['B', b]]))).not.toHaveProperty('heldToRoute');
  });
  // #2136: GO 71 leaves at 9:08, 9:13 and 9:18 PM only; TTC 320 from 1:37 to 1:59 AM only; TTC 7 stops at 1 AM, then 30 min to the 307.
  it.each([
    ['GO 71, evening', [1268, 1273, 1278], Array.from({ length: 8 }, (_, i) => 1145 + i * 30), 1140, 1380],
    ['TTC 7, late', Array.from({ length: 13 }, (_, i) => 1380 + i * 10), [1530, 1559], 1380, 1560],
    ['TTC 320, late', [1537, 1542, 1547, 1552, 1556, 1559], [1385, 1400, 1420, 1445, 1470, 1500], 1380, 1560],
  ])('a route that runs only a short part of the window never holds it where riders wait longer outside its hours (%s)', (_, brief, other, start, end) => {
    const all = [...brief, ...other].sort((x, y) => x - y);
    expect(combinedReading(all, start, end, new Map([['brief', brief], ['other', other]])).heldToRoute).not.toBe('brief');
  });
  it('a steady route that starts 16 minutes in still holds it, where no long wait falls outside its hours', () => {
    const steady = [376, ...r29.slice(2)], all = [...steady, ...r3].sort((x, y) => x - y);
    expect(combinedReading(all, 360, 540, new Map([['29', steady], ['3', r3]])).heldToRoute).toBe('29');
  });
});

describe('stop_frequency\'s every-route reading is held the same way (#1686, #1647)', () => {
  it('and its range ends at the longest wait there, never at that route\'s own (CIV-7296)', () => {
    const [stop] = allRoutesReading([{ towards: ['East'], starts: merged, byRoute: new Map([['29', r29], ['3', r3]]) }]).stops;
    expect(stop.periods[periodWithHours('amPeak')]).toMatchObject({ every: 'every 9–19 min', longestWaitMinutes: 19 });
  });
  // CIV-5288 case 3 (#1647): Queen/Spadina's 501 row reads 9 (from its measuring stop) but its departures here read 10, so
  // every route together reads 10 and is not held to the row's 9: only departures at this stop count.
  it('Queen/Spadina: a route whose departures here read 10 leaves a combined 10 alone', () => {
    const r501 = Array.from({ length: 18 }, (_, i) => 360 + i * 10), r510 = [365, 395, 425, 455, 485, 515];
    const all = [...r501, ...r510].sort((x, y) => x - y);
    const own = combinedReading(r501, 360, 540).every;
    const [stop] = allRoutesReading([{ towards: ['East'], starts: all, byRoute: new Map([['501', r501], ['510', r510]]) }]).stops;
    const am = stop.periods[periodWithHours('amPeak')] as unknown as { every: string; heldToRoute?: string };
    expect(own).toBe('every 10 min');
    expect(am.heldToRoute).toBeUndefined();
    expect(am.every).not.toBe('every 9 min');
  });
  it('one route asked for is never held', () => {
    const [stop] = allRoutesReading([{ towards: ['East'], starts: merged, byRoute: new Map([['29', r29], ['3', r3]]) }], true).stops;
    expect(stop.periods[periodWithHours('amPeak')]).not.toHaveProperty('heldToRoute');
  });
  it('a held wait far longer than the usual one is said, never left out (CIV-6859: Vail Golden Peak, weekday evening)', () => {
    const quick = Array.from({ length: 11 }, (_, i) => 1141 + i * 11), rare = [1147, 1252, 1362];
    const r = combinedReading([...quick, ...rare].sort((x, y) => x - y), 1140, 1380, new Map([['INT', quick], ['GC', rare]]));
    expect(r.every).toBe('usually every 17 min, with waits up to 110 min');
    expect(r).not.toHaveProperty('heldToRoute');
  });
  it('the usual wait is the middle one, or the average if longer, never a slower reading (CAMBUS 2533934, weekday PM peak)', () => {
    expect(middleOrAverageWait([0, 5, 10, 25, 30, 35, 50, 55, 60, 75])).toBe(8);
    expect(middleOrAverageWait([0, 10, 20, 30, 31, 32])).toBe(10);
    expect(middleOrAverageWait([5])).toBeNull();
  });
});

describe('a combined range starts at a wait that happens (CIV-6918)', () => {
  const at = (first: number, waits: number[]) => waits.reduce((list, w) => [...list, list[list.length - 1] + w], [first]);
  it.each([
    ['TTC Finch West', [10, 15, 194], 120, 360, 'uneven: waits up to 194 min'],
    ['Spokane Maple at Indiana', [...Array<number>(10).fill(15), 30], 900, 1140, 'every 15–30 min'],
    ['Hamilton Gray at Roxborough', [30, 32, 30, 30, 58], 1140, 1380, 'every 30–58 min'],
  ])('%s', (_, waits, start, end, words) => {
    expect(combinedReading(at(start + 5, waits), start, end).every).toBe(words);
  });
  it('counts the wait to the 6 AM bus overnight, as the reading does (King County 5th Ave NE & NE 103rd St, weekday)', () => {
    const r67 = [360, 1602, 1662], other = [1564];
    expect(combinedReading([...r67, ...other], 1560, 1800, new Map([['67', r67], ['other', other]])).every).toBe('every 60–99 min');
  });
  it.each<[string, Array<[string, number[]]>, number, number, string]>([
    ["a range's held end hides a longer wait (TCAT 1530, Sunday midday)", [['30', [550, 580, 610, 640, 670, 700, 734, 755, 770, 785, 800, 815, 830, 845, 860, 875, 890]], ['51', [564, 629, 694, 759, 831]], ['92', [816, 846, 876]]], 540, 900, 'usually every 14 min, with waits up to 34 min'],
    ["the new low end shows no range (Union City 79134, Saturday evening)", [['4', [1166]], ['2', [1143, 1159, 1173]], ['3', [1163]]], 1140, 1380, 'usually every 8 min, with waits up to 16 min'],
  ])('gives the usual and the longest wait where %s (CIV-6918)', (_, parts, start, end, words) => {
    const r = combinedReading(parts.flatMap(([, list]) => list).sort((a, b) => a - b), start, end, new Map(parts));
    expect(r.every).toBe(words);
    expect(r).not.toHaveProperty('heldToRoute');
  });
  it('a held line with no range gives the usual wait, not the held route\'s (Kingston S02075, weekday evening)', () => {
    const r15 = [1148, 1178, 1208, 1266, 1326], others = [1155, 1215, 1274];
    const r = combinedReading([...r15, ...others].sort((a, b) => a - b), 1140, 1380, new Map([['15', r15], ['others', others]]));
    expect(r).toMatchObject({ heldToRoute: '15', every: 'every 41 min' });
  });
});
