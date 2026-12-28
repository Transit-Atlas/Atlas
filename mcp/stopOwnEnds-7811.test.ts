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
});
