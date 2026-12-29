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
    const saturday = file([at(0, 38), at(1, 0), at(1, 20)]), sunday = file([at(0, 14), at(0, 36), at(1, 22)]), weekday = file([at(0, 36), at(1, 18)]);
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
    expect(late(saturday, { before: weekday, next: null })).toBe('Every 22 min from 11 PM to 11:38 PM');
  });
  it('never gives every destination together an earlier end than a row that keeps the part\'s own: Hamilton 35 at 356261, "via Garth"', () => {
    const words = { [LATE]: 'Every 35 min from 11 PM to 2 AM' }, day = [{ trips: [...trips('Steeles via Garth', every(at(6, 0), at(25, 0), 60)), ...trips('Steeles', every(at(6, 26), at(25, 26), 60))] }];
    const read = (first: Record<string, string>) => withStopLongestWaits({ routes: [{ route: '373', allDestinations: words, destinations: [{ towards: 'Steeles via Garth', direction: 1, periods: first }, { towards: 'Steeles', direction: 1, periods: {} }] }] }, day, new Map([['373', '373']])).routes[0];
    const row = read({ [LATE]: 'Every 70 min from 11 PM to 2 AM' });
    expect((row.destinations[0] as { periods: Record<string, string> }).periods[LATE]).toBe('Every 70 min from 11 PM to 2 AM');
    expect(row.allDestinations![LATE]).toBe(words[LATE]);
    expect(read({}).allDestinations![LATE]).toMatch(/to 1(:\d\d)? AM$/);
  });
  it('never starts every destination together after a row that keeps the part\'s start: GO 15 at 02619, Brantford\'s from 9 AM', () => {
    const MID = 'Midday (9 AM–3 PM)', row = { towards: 'Brantford', direction: 1, periods: { [MID]: 'Every 106 min from 9 AM to 2:59 PM' } };
    const at3 = [...trips('Brantford', [at(8, 0), at(14, 59), at(18, 0)]), ...trips('Aldershot', [at(11, 28), at(12, 40), at(13, 50)])];
    const all = (rows: Array<{ towards: string; direction: number; periods: Record<string, string> }>) => (withStopLongestWaits({ routes: [{ route: '373', destinations: rows, allDestinations: { [MID]: 'Every 70 min from 9 AM to 3 PM' } }] }, [{ trips: at3 }], new Map([['373', '373']])).routes[0] as unknown as { allDestinations: Record<string, string> }).allDestinations[MID];
    expect(all([row, { towards: 'Aldershot', direction: 1, periods: { [MID]: 'Every 70 min from 11:28 AM to 1:50 PM' } }])).toBe('Every 70 min from 9 AM to 3 PM');
    expect(all([{ ...row, periods: { [MID]: '1 trip from 2–3 PM' } }, { towards: 'Aldershot', direction: 1, periods: { [MID]: 'Every 70 min from 11:28 AM to 1:50 PM' } }])).toBe('Every 70 min from 11:28 AM to 2:59 PM');
  });
  it('reads the widest of a row\'s hours: TTC 300 at 573 gives two sets, to 9 AM and to 8:21', () => {
    const row = { towards: 'Kennedy', direction: 0, periods: { [AM]: 'Every 10 min from 6 AM to 9 AM; with every branch that shares this stretch counted together, every 5 min from 6 AM to 8:21 AM' } };
    const kennedy = trips('Kennedy', every(at(5, 1), at(7, 41), 10)), park = trips('Victoria Park Stn', every(at(7, 46), at(8, 26), 5));
    const got = withStopLongestWaits({ routes: [{ route: '373', destinations: [row, { towards: 'Victoria Park Stn', direction: 0, periods: { [AM]: 'Every 5 min from 8:12 AM to 9 AM' } }], allDestinations: { [AM]: 'Every 5 min from 6 AM to 9 AM' } }] }, [{ trips: [...kennedy, ...park].map(t => ({ ...t, direction: 0 })) }], new Map([['373', '373']]));
    expect((got.routes[0] as unknown as { allDestinations: Record<string, string> }).allDestinations[AM]).toBe('Every 5 min from 6 AM to 9 AM');
  });
  it('keeps a row\'s end where a bus whose sign has no row leaves after it, unless a line for every destination counts it: CityLink NAVY at 1973', () => {
    const EVENING = 'Evening (7–11 PM)', words = { [EVENING]: 'Every 29 min from 7 PM to 11 PM' };
    const buses = [...trips('Turners Station', every(at(17, 19), at(22, 22), 30)), ...trips('Turner Station', [at(22, 50), at(23, 37), at(24, 38)])];
    expect(read(words, buses).periods).toEqual(words);
    const beside = { towards: 'Dundalk', direction: 1, periods: { [EVENING]: '1 trip from 7–8 PM' } };
    expect(read(words, buses, [beside]).periods).toEqual(words);
    // With its own row, that bus is not this one's.
    expect(read(words, buses, [beside, { towards: 'Turner Station', direction: 1, periods: { [EVENING]: '1 trip from 10–11 PM' } }]).periods).toEqual({ [EVENING]: 'Every 29 min from 7 PM to 10:19 PM' });
    const all = withStopLongestWaits({ routes: [{ route: '373', destinations: [{ towards: 'Turners Station', direction: 1, periods: words }, beside], allDestinations: { [EVENING]: 'Every 28 min from 7 PM to 11 PM' } }] }, [{ trips: buses }], new Map([['373', '373']]));
    expect((all.routes[0].destinations[0] as { periods: Record<string, string> }).periods).toEqual({ [EVENING]: 'Every 29 min from 7 PM to 10:19 PM' });
  });
  it('counts a bus at the very start of the part: CTA 55 at 14122, 2:00 and then 4:59 AM', () => {
    const words = { [NIGHT]: 'Every 40 min from 2 AM to 6 AM' };
    expect(read(words, trips('Steeles', [at(0, 8), at(0, 33), at(1, 0), at(1, 30), at(2, 0), at(4, 59), at(5, 24), at(5, 44), ...every(at(6, 2), at(23, 44), 10)])).periods).toEqual(words);
  });
  it('reads every break of a day with more than one: GCRTA 26-26A at 02806, to Crocker Park at 4:51 AM and from 8 to 9:59 PM', () => {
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
