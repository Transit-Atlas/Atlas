import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { comparedDate, findComparison, holdsSeasonBefore, savedNewestFirst, NotFetchedError, pickComparison, routesThatDiffer, savedWeeks, type SavedFile, type SavedWeek } from '../comparisonWeeks';

/** CIV-7510: the two weeks a schedule comparison sets side by side follow the map by themselves. */
type Period = { from: string; to: string; starts: Record<string, string[]>; days?: string };
const ROUTES = Array.from({ length: 20 }, (_, i) => String(i + 1));
/** Every route at these times, with some routes' own times on top. */
const every = (times: string[], own: Record<string, string[]> = {}): Record<string, string[]> => ({ ...Object.fromEntries(ROUTES.map(r => [r, times])), ...own });
const some = (n: number, times: string[]): Record<string, string[]> => Object.fromEntries(ROUTES.slice(0, n).map(r => [r, times]));
const FULL = ['07:00:00', '08:00:00', '09:00:00', '10:00:00'];
const LATER = ['07:10:00', '08:10:00', '09:10:00', '10:10:00'];

function feed(periods: Period[], names: Record<string, string> = {}): GtfsData {
  const trips: unknown[] = [], stopTimes: unknown[] = [];
  const calendar = periods.map((p, i) => {
    for (const [route, times] of Object.entries(p.starts)) times.forEach((t, n) => {
      const trip_id = `${i}-${route}-${n}`;
      trips.push({ trip_id, route_id: route, service_id: `s${i}` });
      stopTimes.push({ trip_id, stop_id: 'a', stop_sequence: '1', departure_time: t, arrival_time: t }, { trip_id, stop_id: 'b', stop_sequence: '2', departure_time: '23:00:00', arrival_time: '23:00:00' });
    });
    const d = p.days ?? '1111111';
    return { service_id: `s${i}`, monday: d[0], tuesday: d[1], wednesday: d[2], thursday: d[3], friday: d[4], saturday: d[5], sunday: d[6], start_date: p.from, end_date: p.to };
  });
  return { agencies: [], routes: [...new Set(periods.flatMap(p => Object.keys(p.starts)))].map(r => ({ route_id: r, route_short_name: names[r] ?? r, route_long_name: `Line ${r}` })), trips, stops: [], stopTimes, calendar, calendarDates: [], shapes: [] } as unknown as GtfsData;
}
const weeksOf = (periods: Period[], file = 'map', last = '20270201') => savedWeeks(feed(periods), file, { region: 'Ontario', last });
const pick = (periods: Period[], mapMonday: string) => pickComparison(weeksOf(periods, 'map', mapMonday), 'map', mapMonday);
const days = (p: ReturnType<typeof pickComparison>) => p && { before: p.before.monday, after: p.after.monday, changed: p.changed, of: p.of };

describe('the weeks of a saved file', () => {
  it('never offers a holiday week or a two-week Christmas break', () => {
    const weeks = weeksOf([
      { from: '20261102', to: '20261220', starts: every(FULL) },
      { from: '20261221', to: '20270103', starts: some(8, FULL) },
      { from: '20270104', to: '20270228', starts: every(FULL) },
    ]);
    const ordinary = weeks.filter(w => w.routes).map(w => w.monday);
    expect(weeks.filter(w => !w.routes).map(w => w.monday)).toEqual(['20261221', '20261228']);
    expect(ordinary.at(0)).toBe('20261102');
    expect(ordinary.slice(-5)).toEqual(['20270104', '20270111', '20270118', '20270125', '20270201']);
  });

  it('nor a two-week break with no public holiday in it', () => {
    const weeks = weeksOf([
      { from: '20261102', to: '20261129', starts: every(FULL) },
      { from: '20261130', to: '20261213', starts: some(8, FULL) },
      { from: '20261214', to: '20270228', starts: every(FULL) },
    ]);
    expect(weeks.filter(w => !w.routes).map(w => w.monday)).toEqual(expect.arrayContaining(['20261130', '20261207']));
  });

  it('leaves out a week the file covers only in part', () => {
    expect(weeksOf([{ from: '20261118', to: '20261213', starts: every(FULL) }]).map(w => w.monday)).toEqual(['20261123', '20261130', '20261207']);
  });
});

describe('how many routes differ', () => {
  const week = (starts: Record<string, string[]>, names: Record<string, string> = {}, daysRun?: string): SavedWeek =>
    savedWeeks(feed([{ from: '20261102', to: '20261129', starts, days: daysRun }], names), 'f', { region: 'Ontario', last: '20261102' })[0];
  it('counts a route that runs on one side only, and a respelled one once', () => {
    const { 20: _gone, ...fewer } = every(FULL);
    expect(routesThatDiffer(week(every(FULL)), week(fewer))).toEqual({ changed: 1, of: 20 });
    expect(routesThatDiffer(week(every(FULL), { 1: 'X-IND' }), week(every(FULL), { 1: 'X IND' }))).toMatchObject({ changed: 0 });
  });
  it('reads start times, not trip counts alone', () => {
    expect(routesThatDiffer(week(every(FULL)), week(every(FULL, { 3: LATER })))).toEqual({ changed: 1, of: 20 });
  });
  it('a route on other weekdays is read on one it runs on in both weeks (CIV-6866)', () => {
    const part = (times: string[]) => savedWeeks(feed([{ from: '20261102', to: '20261129', starts: every(FULL) }, { from: '20261102', to: '20261129', starts: { F: times }, days: '0000100' }]), 'f', { region: 'Ontario', last: '20261102' })[0];
    expect(routesThatDiffer(part(FULL), part(FULL))).toEqual({ changed: 0, of: 21 });
    expect(routesThatDiffer(part(FULL), part(LATER))).toEqual({ changed: 1, of: 21 });
  });
});

describe('weekends, which the comparison reads too', () => {
  const week = (...periods: Period[]) => savedWeeks(feed(periods), 'f', { region: 'Ontario', last: '20261102' })[0];
  const on = (days: string, starts: Record<string, string[]>, to = '20261129'): Period => ({ from: '20261102', to, starts, days });
  const weekdays = on('1111100', every(FULL));
  it('counts a route whose Saturday or Sunday times alone changed', () => {
    expect(routesThatDiffer(week(weekdays, on('0000010', every(FULL))), week(weekdays, on('0000010', every(FULL, some(4, LATER)))))).toEqual({ changed: 4, of: 20 });
    expect(routesThatDiffer(week(weekdays, on('0000001', every(FULL))), week(weekdays, on('0000001', every(FULL, some(5, LATER)))))).toEqual({ changed: 5, of: 20 });
  });
  it('counts a weekend-only route that is gone, and Saturday service that ended', () => {
    const extra = on('0000011', { W: FULL });
    expect(routesThatDiffer(week(weekdays, extra, on('0000011', every(FULL))), week(weekdays, on('0000011', every(FULL))))).toEqual({ changed: 1, of: 21 });
    expect(routesThatDiffer(week(weekdays, on('0000011', every(FULL))), week(weekdays, on('0000001', every(FULL))))).toEqual({ changed: 20, of: 20 });
  });
  it('says nothing about a weekend past the end of a file', () => {
    const endsFriday = week(on('1111100', every(FULL), '20261106'), on('0000011', every(FULL), '20261106'));
    expect(endsFriday.weekend).toEqual([]);
    expect(routesThatDiffer(endsFriday, week(weekdays, on('0000011', every(FULL))))).toEqual({ changed: 0, of: 20 });
  });
});

describe('the pair', () => {
  const autumn = { from: '20261102', to: '20261220', starts: every(FULL) };
  const winter = { from: '20261221', to: '20270228', starts: every(FULL, some(8, LATER)) };

  it('finds a change inside one file, and goes over the Christmas weeks', () => {
    expect(days(pick([autumn, winter], '20270104'))).toEqual({ before: '20261214', after: '20270104', changed: 8, of: 20 });
    expect(comparedDate('20270104')).toBe('20270106');
  });

  it('in the holidays, keeps to the last ordinary week', () => {
    expect(pick([{ ...autumn, from: '20261005', to: '20261101' }, { ...autumn, starts: every(FULL, some(3, LATER)) }, winter], '20261228')?.after.monday).toBe('20261214');
  });

  it('lets small changes add up, each week set against the newest', () => {
    const step = (from: string, to: string, n: number): Period => ({ from, to, starts: every(FULL, some(n, LATER)) });
    const p = pick([step('20261026', '20261108', 0), step('20261109', '20261122', 1), step('20261123', '20261220', 2)], '20261214');
    expect(days(p)).toEqual({ before: '20261102', after: '20261214', changed: 2, of: 20 });
  });

  it('with no other schedule saved, uses the oldest ordinary week', () => {
    const p = pick([{ from: '20261102', to: '20261220', starts: every(FULL) }], '20261214');
    expect(days(p)).toEqual({ before: '20261102', after: '20261214', changed: 0, of: 20 });
    expect(p!.otherSchedule).toBe(false);
  });

  it('never picks one odd week', () => {
    // A detour week: a third of the routes at other times, as before and after it.
    const p = pick([
      { from: '20261005', to: '20261108', starts: every(LATER) },
      { from: '20261109', to: '20261122', starts: every(FULL) },
      { from: '20261123', to: '20261129', starts: every(FULL, some(7, LATER)) },
      { from: '20261130', to: '20261220', starts: every(FULL) },
    ], '20261214');
    expect(p!.before.monday).toBe('20261102');
  });

  it("is none while the map's file has no ordinary week", () => {
    expect(pick([{ from: '20261220', to: '20270102', starts: every(FULL) }], '20261228')).toBeNull();
  });
});

describe('reading the saved files', () => {
  const files: Record<string, Period[]> = {
    '20270228-map': [{ from: '20261130', to: '20270228', starts: every(FULL) }],
    '20261220-b': [{ from: '20261102', to: '20261220', starts: every(FULL) }],
    '20261101-c': [{ from: '20260907', to: '20261101', starts: every(LATER) }],
    '20260906-d': [{ from: '20260701', to: '20260906', starts: every(LATER) }],
  };
  const list = (names: string[]): SavedFile[] => names.map(name => ({ name, end: /^\d{8}/.exec(name)?.[0] ?? null }));
  const find = async (names: string[], over: Record<string, Period[] | null> = {}) => {
    const read: string[] = [], said: string[] = [];
    const r = await findComparison(list(names), {
      mapFile: '20270228-map', mapMonday: '20270118', say: l => said.push(l),
      read: async f => { read.push(f.name); const p = { ...files, ...over }[f.name]; if (!p) throw new Error('broken'); return savedWeeks(feed(p), f.name, { region: 'Ontario', last: '20270118' }); },
    });
    return { read, said, before: r.pair?.before, after: r.pair?.after, unread: r.unread.map(f => f.name) };
  };

  it('stops at the file that settles it', async () => {
    const r = await find(Object.keys(files));
    expect(r.read).toEqual(['20270228-map', '20261220-b', '20261101-c']);
    expect(r.before).toMatchObject({ monday: '20261026', file: '20261101-c' });
    expect(r.after).toMatchObject({ monday: '20270118', file: '20270228-map' });
    expect(r.unread).toEqual(['20260906-d']);
  });

  it('reads each week from the newest file, and ignores one newer than the map has', async () => {
    const r = await find(['20270331-new', ...Object.keys(files)], { '20270331-new': [{ from: '20261102', to: '20270331', starts: every(LATER) }], '20261220-b': [{ from: '20261019', to: '20261220', starts: every(FULL) }] });
    expect(r.read).not.toContain('20270331-new');
    expect(r.before).toMatchObject({ monday: '20261005', file: '20261101-c' });
  });

  it('goes on past a file it cannot read, and says so', async () => {
    const r = await find(Object.keys(files), { '20261220-b': null });
    expect(r.said).toEqual(['20261220-b left out: broken']);
    expect(r.before!.file).toBe('20261101-c');
  });

  it('picks nothing when a file it needs could not be fetched', async () => {
    await expect(findComparison(list(Object.keys(files)), {
      mapFile: '20270228-map', mapMonday: '20270118',
      read: async f => { if (f.name === '20261220-b') throw new NotFetchedError('down'); return savedWeeks(feed(files[f.name]), f.name, { region: 'Ontario', last: '20270118' }); },
    })).rejects.toThrow('down');
  });

  it('puts an old file added to the archive late behind the ones that followed it', () => {
    const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
    const order = savedNewestFirst([
      { name: 'spring, added late', end: '20260620', at: at('2026-12-30') },
      { name: 'map', end: '20270228', at: at('2026-12-20') },
      { name: 'held', end: '20270331', at: at('2026-12-28') },
      { name: 'summer', end: '20260906', at: at('2026-06-25') },
      { name: 'undated', end: null, at: at('2026-10-01') },
    ]).map(f => f.name);
    expect(order).toEqual(['held', 'map', 'undated', 'summer', 'spring, added late']);
  });

  it("stops when the map's file isn't saved", async () => {
    await expect(find(['20261220-b'])).rejects.toThrow("isn't in the archive");
  });
});

it('knows whether a file holds an earlier week of a season', () => {
  expect(holdsSeasonBefore('20260906', '20261219', '20270106')).toBe(true);
  expect(holdsSeasonBefore('20260906', '20261130', '20270106')).toBe(false);
  expect(holdsSeasonBefore('20270104', '20270331', '20270106')).toBe(false);
});
