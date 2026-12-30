/**
 * CIV-7015, CIV-7017 (Atlas-Internal#2184): stop_frequency gives each stop its own longest wait, from its own departures. Times are the
 * published timetables' of December 2026.
 */
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { withStopLongestWaits } from './stopLongestWaits';

const trips = (route: string, direction: number, towards: string, starts: number[]) => starts.map(start => ({ route, direction, towards, start }));
const names = new Map([['41', '41'], ['76', '76'], ['168', '168']]);
const PM = 'PM peak (3–7 PM)', MIDDAY = 'Midday (9 AM–3 PM)', NIGHT = 'Overnight (2–6 AM)';
const at = (h: number, m: number) => h * 60 + m;

describe('the longest wait at a stop (CIV-7015)', () => {
  it('is read from the row\'s own departures there: Fresno 41 at Chestnut & Dwight, 33 min from 5:11 PM', () => {
    const card = { routes: [{ route: '41', destinations: [{ towards: 'Harding', direction: 0, periods: { [PM]: 'Every 30 min from 3 PM to 7 PM' } }] }] };
    const read = withStopLongestWaits(card, [{ trips: trips('41', 0, 'Harding', [at(14, 11), at(15, 11), at(15, 41), at(16, 11), at(16, 41), at(17, 11), at(17, 44), at(18, 14), at(20, 0)]) }], names);
    // Not the hour before the first bus of the period, nor the wait after its last.
    expect(read.routes[0].destinations[0]).toMatchObject({ longestWaits: { [PM]: '33 min, between 5:11 PM and 5:44 PM' } });
    expect(read.longestWaitsNote).toContain('never another stop\'s');
  });
  it('counts each destination alone, and every destination together: River Valley 76, 60 min', () => {
    const card = { routes: [{ route: '76', destinations: [
      { towards: "Beiter's Home Center", direction: 0, periods: { [MIDDAY]: 'Every 80 min from 9 AM to 3 PM' } },
      { towards: 'Charles St & Central St', direction: 0, periods: { [MIDDAY]: '2 trips' } },
    ], allDestinations: { [MIDDAY]: 'Every 60 min from 9 AM to 3 PM' } }] };
    const read = withStopLongestWaits(card, [{ trips: [...trips('76', 0, "Beiter's Home Center", [at(9, 47), at(10, 47), at(12, 47), at(13, 47)]), ...trips('76', 0, 'Charles St & Central St', [at(11, 47), at(14, 47)])] }], names);
    expect(read.routes[0]).toMatchObject({
      destinations: [{ longestWaits: { [MIDDAY]: '120 min, between 10:47 AM and 12:47 PM' } }, { longestWaits: { [MIDDAY]: '2 trips, 180 min apart' } }],
      allDestinationsLongestWaits: { [MIDDAY]: '60 min, between 9:47 AM and 10:47 AM' },
    });
  });
  it('leaves it out where it is shorter than the row\'s own figure, and says so once: Centro Sy 40, 120 beside 80', () => {
    const card = { routes: [{ route: '41', destinations: [{ towards: 'Hub', direction: 0, periods: { [MIDDAY]: 'Every 120 min from 9 AM to 3 PM' } }] }] };
    const read = withStopLongestWaits(card, [{ trips: trips('41', 0, 'Hub', [at(9, 53), at(11, 13)]) }], names);
    // CIV-7811: from its own first bus, with no end that comes less than one wait after it.
    expect(read.routes).toEqual([{ route: '41', destinations: [{ towards: 'Hub', direction: 0, periods: { [MIDDAY]: 'Every 120 min from 9:53 AM to 3 PM' } }] }]);
    expect(read).not.toHaveProperty('longestWaitsNote');
    expect(read.noLongestWaitNote).toBe(MCP_ANSWER_NOTES.stopNoLongestWait);
  });
  it('counts a trip whose sign names no place where only one row can be its, and gives none where two could: PVPTA\'s Silver, 4:52 PM', () => {
    const row = (towards: string) => ({ towards, direction: 0, periods: { [PM]: 'Every 43 min from 3 PM to 7 PM' } });
    const signed = trips('41', 0, 'Mall', [at(15, 27), at(15, 46)]), blank = trips('41', 0, '', [at(16, 52)]);
    const one = withStopLongestWaits({ routes: [{ route: '41', destinations: [row('Mall')] }] }, [{ trips: [...signed, ...blank] }], names);
    expect(one.routes[0].destinations[0]).toMatchObject({ longestWaits: { [PM]: '66 min, between 3:46 PM and 4:52 PM' } });
    const two = withStopLongestWaits({ routes: [{ route: '41', destinations: [row('Mall'), row('Pier')] }] }, [{ trips: [...signed, ...trips('41', 0, 'Pier', [at(16, 0), at(17, 0)]), ...blank] }], names);
    expect(two.routes[0].destinations.some(d => 'longestWaits' in d)).toBe(false);
  });
  it('counts the first bus after the hours where the figure is longer than the waits inside them, and leaves out a wait shorter than a range\'s longer end', () => {
    const read = (words: string, starts: number[]) => withStopLongestWaits({ routes: [{ route: '41', destinations: [{ towards: 'Harding', direction: 0, periods: { [PM]: words } }] }] }, [{ trips: trips('41', 0, 'Harding', starts) }], names).routes[0].destinations[0];
    expect(read('Every 60 min from 3 PM to 7 PM', [at(16, 0), at(16, 50), at(17, 40), at(19, 0)])).toMatchObject({ longestWaits: { [PM]: '80 min, between 5:40 PM and 7 PM' } });
    expect(read('Every 20\u201360 min from 3 PM to 7 PM', [at(16, 0), at(16, 20), at(16, 50)])).not.toHaveProperty('longestWaits');
  });
  it('gives a wait only where it fits the row\'s own trip count, where the timetable has more than one sign for it (Bettendorf 1, Saturday 3-7 PM)', () => {
    const read = (words: string) => withStopLongestWaits({ routes: [{ route: '41', destinations: [{ towards: 'Outbound', direction: 0, periods: { [PM]: words } }] }] }, [{ trips: [...trips('41', 0, 'Outbound', [at(15, 16), at(16, 16)]), ...trips('41', 0, 'Mall', [at(17, 46)])] }], names).routes[0].destinations[0] as { longestWaits?: Record<string, string> };
    expect(read('3 trips from 3-7 PM').longestWaits).toEqual({ [PM]: '90 min, between 4:16 PM and 5:46 PM' });
    expect(read('2 trips from 3-5 PM').longestWaits).toEqual({ [PM]: '2 trips, 60 min apart' });
    // Which trips a wait in minutes was read from isn't known, and the two readings differ.
    expect(read('Every 60 min from 3 PM to 7 PM').longestWaits).toBeUndefined();
    expect(read('4 trips from 3-7 PM').longestWaits).toBeUndefined();
  });
  it('says nothing of a missing one where every row with a figure has it, or the row has no figure', () => {
    const card = { routes: [{ route: '41', destinations: [
      { towards: 'Harding', direction: 0, periods: { [PM]: 'Every 30 min from 3 PM to 7 PM' } },
      { towards: 'Shaw', direction: 0, periods: { [PM]: '1 trip' } },
    ] }] };
    const read = withStopLongestWaits(card, [{ trips: [...trips('41', 0, 'Harding', [at(16, 0), at(16, 30)]), ...trips('41', 0, 'Shaw', [at(17, 0)])] }], names);
    expect(read).not.toHaveProperty('noLongestWaitNote');
  });
  // TTC 334 at stop 2246, Sunday 6-9 AM: 6:08 and 7:21 are signed Kennedy, 6:31, 6:51 and 7:11 "Kennedy via Mount Dennis".
  const AM = 'AM peak (6–9 AM)';
  const kennedy = (periods: Record<string, string>) => withStopLongestWaits({ routes: [{ route: '76', destinations: [{ towards: 'Kennedy', direction: 0, periods }, { towards: 'Morningside', direction: 0, periods: {} }] }] },
    [{ trips: [...trips('76', 0, 'Kennedy', [at(6, 8), at(7, 21), at(7, 41), at(8, 1)]), ...trips('76', 0, 'Kennedy via Mount Dennis', [at(6, 31), at(6, 51), at(7, 11), at(7, 31), at(7, 51)]), ...trips('76', 0, 'Morningside', [at(6, 18)])] }], names);
  it('gives none where buses to the same place by another path would shorten it (TTC 334 to Kennedy)', () => {
    const read = kennedy({ [AM]: 'Every 20 min from 6 AM to 9 AM' });
    expect(read.routes[0].destinations[0]).not.toHaveProperty('longestWaits');
    expect(read.noLongestWaitNote).toBe(MCP_ANSWER_NOTES.stopNoLongestWait);
    expect(kennedy({ [AM]: '4 trips' }).routes[0].destinations[0]).toMatchObject({ longestWaits: { [AM]: '73 min, between 6:08 AM and 7:21 AM' } });
  });
  it('says so where the figure for all destinations has no longest wait, though each destination has one', () => {
    const both = (direction: number) => withStopLongestWaits({ routes: [{ route: '76', destinations: [{ towards: 'A', direction: 0, periods: { [AM]: 'Every 30 min' } }, { towards: 'B', direction, periods: { [AM]: 'Every 30 min' } }], allDestinations: { [AM]: 'Every 15 min' } }] },
      [{ trips: [...trips('76', 0, 'A', [at(6, 0), at(6, 30), at(7, 0), at(7, 30)]), ...trips('76', direction, 'B', [at(6, 15), at(6, 45), at(7, 15), at(7, 45)])] }], names);
    expect(both(1).noLongestWaitNote).toBe(MCP_ANSWER_NOTES.stopNoLongestWait);
    expect(both(0)).not.toHaveProperty('noLongestWaitNote');
  });
  it('never calls two trips as far apart as the wait to the next bus after them', () => {
    const read = withStopLongestWaits({ routes: [{ route: '76', destinations: [{ towards: 'A', direction: 0, periods: { [AM]: 'Every 60 min' } }] }] }, [{ trips: trips('76', 0, 'A', [at(6, 0), at(6, 40), at(9, 0)]) }], names);
    expect(read.routes[0].destinations[0]).toMatchObject({ longestWaits: { [AM]: '140 min, between 6:40 AM and 9 AM' } });
  });
  it('gives no all-destinations one where the route has one destination there', () => {
    const periods = { [PM]: 'Every 30 min from 3 PM to 7 PM' };
    const card = { routes: [{ route: '41', destinations: [{ towards: 'Harding', direction: 0, periods }], allDestinations: periods }] };
    const read = withStopLongestWaits(card, [{ trips: trips('41', 0, 'Harding', [at(16, 0), at(16, 30)]) }], names);
    expect(read.routes[0].destinations[0]).toHaveProperty('longestWaits');
    expect(read.routes[0]).not.toHaveProperty('allDestinationsLongestWaits');
    expect(read).not.toHaveProperty('noLongestWaitNote');
  });
  it('gives no all-destinations one where the timetable doesn\'t say which way its trips go: they could be both ways together', () => {
    const card = { routes: [{ route: '41', destinations: [{ towards: 'Harding', direction: 0, periods: { [MIDDAY]: 'Every 60 min from 9 AM to 3 PM' } }, { towards: 'Clovis', direction: 0, periods: { [MIDDAY]: 'Every 60 min from 9 AM to 3 PM' } }] }] };
    const starts = [...trips('41', 0, 'Harding', [at(9, 0), at(10, 0), at(11, 0)]), ...trips('41', 0, 'Clovis', [at(9, 30), at(10, 30), at(11, 30)])];
    expect(withStopLongestWaits(card, [{ trips: starts }], names).routes[0]).toHaveProperty('allDestinationsLongestWaits');
    expect(withStopLongestWaits(card, [{ trips: starts.map(({ direction: _, ...t }) => t) }], names).routes[0]).not.toHaveProperty('allDestinationsLongestWaits');
  });
  it('names the night break overnight, and gives a route that runs all night its wait: TTC 168, 2:09 and 5:56 AM', () => {
    const night = (starts: number[]) => withStopLongestWaits({ routes: [{ route: '168', destinations: [{ towards: 'Mount Dennis', direction: 0, periods: { [NIGHT]: 'Every 30 min from 2 AM to 6 AM' } }] }] }, [{ trips: trips('168', 0, 'Mount Dennis', starts) }], names).routes[0].destinations[0];
    expect(night([at(26, 9), at(5, 56)])).toMatchObject({ longestWaits: { [NIGHT]: MCP_ANSWER_NOTES.nightBreak('2:09 AM', '5:56 AM') } });
    expect(night([at(2, 10), at(2, 40), at(3, 10), at(3, 40)])).toMatchObject({ longestWaits: { [NIGHT]: '30 min, between 2:10 AM and 2:40 AM' } });
  });
  it('gives none where it can\'t tell: one trip, a row no trip names, two sides of the street, or both ways together', () => {
    const row = (towards: string, periods: Record<string, string>, direction = 0) => ({ towards, direction, periods });
    const same = <T extends object>(card: T, departures: Parameters<typeof withStopLongestWaits>[1]) => {
      const { noLongestWaitNote: _said, ...read } = withStopLongestWaits(card, departures, names);
      expect(read).toEqual(card);
    };
    const one = (periods: Record<string, string>) => ({ routes: [{ route: '168', destinations: [row('Mount Dennis', periods)] }] });
    same(one({ [PM]: '1 trip' }), [{ trips: trips('168', 0, 'Mount Dennis', [at(16, 0)]) }]);
    same(one({ [PM]: 'Every 30 min' }), [{ trips: [...trips('168', 0, 'Symington', [at(16, 0), at(16, 30)]), ...trips('168', 0, 'Dundas', [at(17, 0), at(17, 30)])] }]);
    same(one({ [PM]: 'Every 30 min' }), [{ trips: trips('168', 0, 'Mount Dennis', [at(16, 0), at(16, 30)]) }, { trips: trips('168', 0, 'Mount Dennis', [at(16, 5), at(16, 35)]) }]);
    same({ routes: [{ route: '168', destinations: [], allDestinations: { [PM]: 'Irregular' } }] }, [{ trips: [...trips('168', 0, 'A', [at(16, 0)]), ...trips('168', 1, 'B', [at(16, 30)])] }]);
    same(one({ [PM]: 'Every 30 min' }), null);
  });
});
