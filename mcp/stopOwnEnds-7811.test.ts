/**
 * CIV-7811: a stop's words end at its own last bus, and start at its first, where its day ends or starts inside the part of the day.
 * TTC 373's times are the published timetable's of December 2026.
 */
import { describe, expect, it } from 'vitest';
import { withStopLongestWaits } from './stopLongestWaits';

const trips = (towards: string, starts: number[]) => starts.map(start => ({ route: '373', direction: 1, towards, start }));
const every = (first: number, last: number, by: number) => Array.from({ length: Math.floor((last - first) / by) + 1 }, (_, i) => first + i * by);
const at = (h: number, m: number) => h * 60 + m;
const NIGHT = 'Overnight (2–6 AM)', LATE = 'Late (11 PM–2 AM)', AM = 'AM peak (6–9 AM)', MIDDAY = 'Midday (9 AM–3 PM)';
const read = (periods: Record<string, string>, all: ReturnType<typeof trips>, more: object[] = []) =>
  withStopLongestWaits({ routes: [{ route: '373', destinations: [{ towards: 'Steeles', direction: 1, periods }, ...more] }] }, [{ trips: all }], new Map([['373', '373']])).routes[0].destinations[0] as { periods: Record<string, string> };

describe('a stop\'s own first and last bus (CIV-7811)', () => {
  it('ends the night at its last bus: TTC 373 at 8693 on Saturday, 4:35 AM', () => {
    expect(read({ [NIGHT]: 'Every 30 min from 2 AM to 6 AM' }, trips('Steeles', every(at(1, 35), at(4, 35), 30))).periods).toEqual({ [NIGHT]: 'Every 30 min from 2 AM to 4:35 AM' });
  });
  it('starts at its first bus and leaves the parts of the day it runs through', () => {
    const day = trips('Steeles', every(at(6, 32), at(25, 2), 30));
    expect(read({ [AM]: 'Every 30 min from 6 AM to 9 AM', [MIDDAY]: 'Every 30 min from 9 AM to 3 PM', [LATE]: 'Every 30 min from 11 PM to 2 AM' }, day).periods)
      .toEqual({ [AM]: 'Every 30 min from 6:32 AM to 9 AM', [MIDDAY]: 'Every 30 min from 9 AM to 3 PM', [LATE]: 'Every 30 min from 11 PM to 1:02 AM' });
  });
  it('never calls a bus after 6 AM the first where earlier ones run: TTC 506, from 5:29 AM', () => {
    expect(read({ [AM]: 'Every 10 min from 6 AM to 9 AM' }, trips('Steeles', [at(5, 29), at(5, 49), ...every(at(6, 10), at(25, 20), 10)])).periods).toEqual({ [AM]: 'Every 10 min from 6 AM to 9 AM' });
  });
  it('keeps the whole part where buses run all night, or run at both ends of it', () => {
    const words = { [NIGHT]: 'Every 30 min from 2 AM to 6 AM' };
    expect(read(words, trips('Steeles', every(0, at(23, 40), 20))).periods).toEqual(words);
    expect(read(words, trips('Steeles', [...every(at(5, 0), at(23, 30), 30), at(24, 0), at(24, 30), at(25, 0), at(25, 30), at(26, 0), at(26, 30)])).periods).toEqual(words);
  });
  it('gives no end before the words\' own start, or less than one wait after it: GO 33, "from 5:40 PM" with the last at 5:35', () => {
    const PM = 'PM peak (3–7 PM)', words = { [PM]: 'Every 38 min from 5:40 PM to 7 PM' };
    expect(read(words, trips('Steeles', every(at(14, 25), at(17, 35), 38))).periods).toEqual(words);
    expect(read(words, trips('Steeles', every(at(14, 11), at(17, 59), 38))).periods).toEqual(words);
    expect(read(words, trips('Steeles', every(at(15, 0), at(18, 48), 38))).periods).toEqual({ [PM]: 'Every 38 min from 5:40 PM to 6:48 PM' });
  });
  it('gives no start past the words\' own end: Metro Transit 4 at 3375 on Sunday, "to 6:07 PM" with this row\'s first at 6:10', () => {
    const words = { 'PM peak (3–7 PM)': 'Every 30 min from 3 PM to 6:07 PM' };
    expect(read(words, trips('Steeles', every(at(18, 10), at(22, 40), 30))).periods).toEqual(words);
  });
  it('keeps words that already end before the part does, and those of a row whose buses can\'t be told from another\'s', () => {
    const night = trips('Steeles', every(at(1, 35), at(4, 35), 30)), until = { [NIGHT]: 'Every 30 min from 2 AM to 4:05 AM' }, whole = { [NIGHT]: 'Every 30 min from 2 AM to 6 AM' };
    expect(read(until, night).periods).toEqual(until);
    expect(read(whole, [...night, ...trips('', [at(5, 5)])], [{ towards: 'Kipling', direction: 1, periods: whole }]).periods).toEqual(whole);
  });
  it('ends a weekend night at that night\'s last bus, from the next day\'s file: CTA 47 at 4607 on Saturday, 1:22 AM and not Friday night\'s 1:20', () => {
    const words = { [LATE]: 'Every 22 min from 11 PM to 2 AM' }, evening = every(at(5, 40), at(23, 52), 22), file = (tail: number[]) => [{ trips: trips('Steeles', [...tail, ...evening]) }];
    const saturday = file([at(0, 38), at(1, 0), at(1, 20)]), sunday = file([at(0, 14), at(0, 36), at(0, 58), at(1, 22)]), weekday = file([at(0, 36), at(1, 18)]);
    const late = (day: ReturnType<typeof file>, nights: { before: ReturnType<typeof file> | null; next: ReturnType<typeof file> | null } | null) =>
      (withStopLongestWaits({ routes: [{ route: '373', destinations: [{ towards: 'Steeles', direction: 1, periods: words }] }] }, day, new Map([['373', '373']]), nights).routes[0].destinations[0] as { periods: Record<string, string> }).periods[LATE];
    expect(late(saturday, { before: weekday, next: sunday })).toBe('Every 22 min from 11 PM to 1:22 AM');
    expect(late(sunday, { before: saturday, next: weekday })).toBe('Every 22 min from 11 PM to 1:18 AM');
    // Where the day before can't say which buses were its own, the words stay.
    expect(late(saturday, { before: [{ trips: trips('Steeles', [at(1, 0), at(4, 0)]) }], next: sunday })).toBe(words[LATE]);
    // Friday's late buses are signed for another place: Friday night's 1:39 AM is still not Saturday's (CTA 79 at 2754).
    const friday = [{ trips: [...weekday[0].trips, ...trips('Lake Shore', [at(23, 40)])] }], tail = [{ trips: [...saturday[0].trips, ...trips('Lake Shore', [at(1, 30)])] }];
    expect(late(tail, { before: [{ trips: friday[0].trips.filter(t => t.towards !== 'Steeles' || t.start < at(12, 0)) }], next: sunday })).toBe('Every 22 min from 11 PM to 1:22 AM');
    // The next day has no bus here: the night's last is the day's own, before midnight.
    expect(late(file([at(0, 0), at(0, 22)]), { before: weekday, next: null })).toBe('Every 22 min from 11 PM to 11:38 PM');
  });
  it('leaves a route\'s words where it has two rows that way, and its line for every destination: GCRTA 26-26A at 02806, CityLink NAVY at 1973', () => {
    const EVENING = 'Evening (7–11 PM)', words = { [EVENING]: 'Every 29 min from 7 PM to 11 PM' }, together = { [EVENING]: 'Every 28 min from 7 PM to 11 PM' };
    const buses = [...trips('Turners Station', every(at(17, 19), at(22, 22), 30)), ...trips('Dundalk', [at(19, 39)])];
    const card = (destinations: Array<{ towards: string; direction: number; periods: Record<string, string> }>) =>
      withStopLongestWaits({ routes: [{ route: '373', destinations, allDestinations: together }] }, [{ trips: buses }], new Map([['373', '373']])).routes[0] as unknown as { destinations: Array<{ periods: Record<string, string> }>; allDestinations: Record<string, string> };
    const both = card([{ towards: 'Turners Station', direction: 1, periods: words }, { towards: 'Dundalk', direction: 1, periods: { [EVENING]: '1 trip from 7–8 PM' } }]);
    expect([both.destinations[0].periods, both.allDestinations]).toEqual([words, together]);
    // A row the other way doesn't count.
    const other = card([{ towards: 'Turners Station', direction: 1, periods: words }, { towards: 'Dundalk', direction: 0, periods: {} }]);
    expect(other.destinations[0].periods).toEqual({ [EVENING]: 'Every 29 min from 7 PM to 10:19 PM' });
  });
  it('keeps words that give more than one line', () => {
    const words = { [NIGHT]: 'Every 30 min from 2 AM to 6 AM; with every branch, every 15 min from 2 AM to 6 AM' };
    expect(read(words, trips('Steeles', every(at(1, 35), at(4, 35), 30))).periods).toEqual(words);
  });
  it('keeps words with two waits where the new time would come before the change: NJ Transit 166 at 671 on Saturday, last at 12:10 AM, and 167 at 3173, first at 11:54 AM', () => {
    const words = { [LATE]: 'Every 20 min from 11 PM to 12:12 AM, then every 58 min to 2 AM' }, noon = { [MIDDAY]: 'Every 30 min from 9 AM to 10:30 AM, then every 60 min to 3 PM' };
    expect(read(words, trips('Steeles', every(at(5, 10), at(24, 10), 20))).periods).toEqual(words);
    expect(read(noon, trips('Steeles', every(at(11, 54), at(22, 54), 60))).periods).toEqual(noon);
    expect(read(words, trips('Steeles', [...every(at(5, 10), at(24, 10), 20), at(25, 8)])).periods).toEqual({ [LATE]: 'Every 20 min from 11 PM to 12:12 AM, then every 58 min to 1:08 AM' });
  });
  it('keeps a weekend night\'s words where the longest wait names a later bus, the night before\'s: LIRR 6 at 119 on Sunday', () => {
    const words = { [LATE]: 'Every 53 min from 11 PM to 2 AM' }, evening = every(at(6, 47), at(23, 35), 56), file = (tail: number[]) => [{ trips: trips('Steeles', [...tail, ...evening]) }];
    const late = (own: number[]) => withStopLongestWaits({ routes: [{ route: '373', destinations: [{ towards: 'Steeles', direction: 1, periods: words }] }] }, file(own), new Map([['373', '373']]), { before: file([at(0, 24)]), next: file([at(0, 24)]) }).routes[0].destinations[0] as { periods: Record<string, string>; longestWaits?: Record<string, string> };
    expect(late([at(0, 24), at(1, 19)]).longestWaits?.[LATE]).toContain('1:19 AM');
    expect(late([at(0, 24), at(1, 19)]).periods).toEqual(words);
    expect(late([at(0, 22)]).periods).toEqual({ [LATE]: 'Every 53 min from 11 PM to 12:24 AM' });
  });
  it('keeps a lone row\'s end where a bus to another place leaves after it', () => {
    const EVENING = 'Evening (7–11 PM)', words = { [EVENING]: 'Every 29 min from 7 PM to 11 PM' };
    expect(read(words, [...trips('Steeles', every(at(17, 19), at(22, 22), 30)), ...trips('Finch', [at(22, 50), at(23, 37), at(24, 38)])]).periods).toEqual(words);
  });
  it('counts a bus at the very start of the part: CTA 55 at 14122, 2:00 and then 4:59 AM', () => {
    const words = { [NIGHT]: 'Every 40 min from 2 AM to 6 AM' };
    expect(read(words, trips('Steeles', [at(0, 8), at(0, 33), at(1, 0), at(1, 30), at(2, 0), at(4, 59), at(5, 24), at(5, 44), ...every(at(6, 2), at(23, 44), 10)])).periods).toEqual(words);
  });
  it('reads every break of a day with more than one: 4:51 AM and from 8 to 9:59 PM', () => {
    const EVENING = 'Evening (7–11 PM)';
    expect(read({ [EVENING]: 'Every 60 min from 7 PM to 11 PM' }, trips('Steeles', [at(4, 51), at(20, 0), at(20, 59), at(21, 59)])).periods).toEqual({ [EVENING]: 'Every 60 min from 8 PM to 9:59 PM' });
  });
  it('takes no longer wait on a route that runs all night for its first bus: NYCT S78 at 200697 on Saturday, 5:46 and then 6:19 AM', () => {
    const words = { [AM]: 'Every 22 min from 6 AM to 9 AM' };
    expect(read(words, trips('Steeles', [at(2, 15), at(2, 45), at(3, 15), at(3, 45), at(4, 15), at(4, 45), at(5, 16), at(5, 46), at(6, 19), at(6, 49), at(7, 20), at(7, 35), at(7, 50), at(8, 5), at(8, 20), at(8, 50), ...every(at(9, 20), at(25, 49), 20)])).periods).toEqual(words);
  });
  it('keeps a weekend night\'s words where the day before or after couldn\'t be read', () => {
    const words = { [LATE]: 'Every 22 min from 11 PM to 2 AM' };
    expect((withStopLongestWaits({ routes: [{ route: '373', destinations: [{ towards: 'Steeles', direction: 1, periods: words }] }] }, [{ trips: trips('Steeles', every(at(5, 40), at(23, 52), 22)) }], new Map([['373', '373']]), 'unread').routes[0].destinations[0] as { periods: Record<string, string> }).periods).toEqual(words);
  });
  it('leaves the next morning\'s buses out of a weekend night: after 1:40 AM the 3:12 is the next day\'s, not an hourly bus running late', () => {
    const words = { [LATE]: 'Every 60 min from 11 PM to 2 AM' }, evening = every(at(5, 40), at(23, 40), 60);
    const day = [{ trips: trips('Steeles', evening) }], next = [{ trips: trips('Steeles', [at(0, 40), at(1, 40), at(3, 12), at(4, 12), ...evening]) }];
    expect((withStopLongestWaits({ routes: [{ route: '373', destinations: [{ towards: 'Steeles', direction: 1, periods: words }] }] }, day, new Map([['373', '373']]), { before: day, next }).routes[0].destinations[0] as { periods: Record<string, string> }).periods).toEqual({ [LATE]: 'Every 60 min from 11 PM to 1:40 AM' });
  });
  it('moves no start where the bus before still came within the wait and the settled allowance', () => {
    const PM = 'PM peak (3–7 PM)', words = { [PM]: 'Every 120 min from 3 PM to 7 PM' };
    expect(read(words, trips('Steeles', [at(14, 0), at(16, 5)])).periods).toEqual(words);
    expect(read(words, trips('Steeles', [at(13, 0), at(16, 5)])).periods).toEqual({ [PM]: 'Every 120 min from 4:05 PM to 7 PM' });
  });
});
