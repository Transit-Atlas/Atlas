/** CIV-6875: the test question generator reads trips, waits and nights from the agency's own timetable, by Strategy's rules. */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { firstBoarding, isUneven, readFeed, tripsIn, usualWait, waitIn, waitOf, weekday } from '../question-generator/feed';
import { waitWords, type Ctx } from '../question-generator/kit';
import { matchWeek } from '../question-generator/matchWeek';
import { ALWAYS, gradedFeedEnd, gradingNotes, planRound, type Question } from '../question-generator/round';
import { TEMPLATES } from '../question-generator/templates';
import { seededRandom } from '../../shared/seededRandom';

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
type T = { id: string; route: string; service?: string; dir: string; stops: string[]; start: number; pickup?: Record<string, string> };
const MON = '20270104', SAT = '20270109', SUN = '20270110';
/** Stops A to F a kilometre apart, trips ten minutes a stop. */
function gtfs(trips: T[], extra: Partial<GtfsData> = {}): GtfsData {
  const days = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' };
  return {
    routes: [...new Set(trips.map(t => t.route))].map(r => ({ route_id: r, route_short_name: r, route_long_name: '', route_type: '3' })),
    trips: trips.map(t => ({ trip_id: t.id, route_id: t.route, service_id: t.service ?? 'wk', direction_id: t.dir, trip_headsign: '' })),
    stops: ['A', 'B', 'C', 'D', 'E', 'F'].map((s, i) => ({ stop_id: s, stop_name: `${s} St`, stop_lat: String(43 + i / 100), stop_lon: '-79' })),
    stopTimes: trips.flatMap(t => t.stops.map((s, i) => ({ trip_id: t.id, stop_id: s, stop_sequence: String(i), arrival_time: clock(t.start + i * 10), departure_time: clock(t.start + i * 10), pickup_type: t.pickup?.[s] ?? '0' }))),
    calendar: [{ service_id: 'wk', ...days, start_date: '20261201', end_date: '20270630' }, { service_id: 'sat', ...Object.fromEntries(Object.keys(days).map(d => [d, d === 'saturday' ? '1' : '0'])), start_date: '20261201', end_date: '20270630' }],
    calendarDates: [], ...extra,
  } as unknown as GtfsData;
}
const every = (route: string, dir: string, stops: string[], starts: number[], service?: string): T[] => starts.map(start => ({ id: `${route}-${dir}-${stops.at(-1)}-${service ?? ''}${start}`, route, dir, stops, start, service }));
/** Read once: readFeed empties the timetable's stop times as it goes, so a second read of the same one has no routes. */
const readAlready = new WeakMap<GtfsData, ReturnType<typeof readFeed>>();
const read = (g: GtfsData) => readAlready.get(g) ?? readAlready.set(g, readFeed(g, '20261221', '20270315')).get(g)!;
const ctx = (g: GtfsData, seed = 1): Ctx => { const feed = read(g); return { agency: 'Test Transit', feed, routes: feed.routes, today: MON, random: seededRandom(seed), dates: { Weekday: [0, 1, 2, 3, 4].map(i => feed.addDays(MON, i)), Saturday: [SAT], Sunday: [SUN] } }; };
/** Draws until the template gives something, over a few seeds. */
const draw = (id: string, g: GtfsData) => { for (let s = 1; s < 60; s++) { const d = TEMPLATES.find(t => t.id === id)!.draw(ctx(g, s)); if (d) return d; } return null; };

describe('the timetable reader', () => {
  it('counts a trip written at 25:30 with the night before, beside one written at 1:30 the next day', () => {
    const feed = read(gtfs([...every('N', '0', ['A', 'B'], [1470, 1530]), ...every('N', '0', ['A', 'B'], [90], 'sat')]));
    expect(weekday(MON)).toBe(1);
    const friday = feed.addDays(MON, 4);
    expect(tripsIn(feed, feed.routes[0].trips, friday, 1380, 1560, firstBoarding(new Set(['A']))).map(d => d.at)).toEqual([1470, 1530, 1530]);
  });
  it('leaves out arrivals: a trip ending at the stop, and a stop where nobody can board', () => {
    const feed = read(gtfs([...every('1', '0', ['A', 'B', 'C'], [480]), { id: 'x', route: '1', dir: '0', stops: ['A', 'B', 'C'], start: 500, pickup: { B: '1' } }]));
    const at = (s: string) => tripsIn(feed, feed.routes[0].trips, MON, 0, 1440, firstBoarding(new Set([s]))).length;
    expect([at('A'), at('B'), at('C')]).toEqual([2, 1, 0]);
  });
  it('counts two trips in one minute twice as trips and once for the wait', () => {
    expect(waitOf([600, 600, 610, 650].map(at => ({ at, trip: {} as never, index: 0 })))).toMatchObject({ trips: 4, typical: 25, longest: 40, longestFrom: 610 });
  });
  const leaves = (times: number[]) => (start: number, end: number) => times.filter(t => t >= start && t < end).map(at => ({ at, trip: {} as never, index: 0 }));
  it('never calls buses that leave in pairs an hour apart every 5 min (CIV-6971)', () => {
    // Bay Town Trolley 6 and 7, weekdays 3 to 7 PM.
    const pairs = waitOf(leaves([906, 911, 966, 971, 1026, 1031, 1087, 1091])(0, 1440));
    expect([pairs.typical, isUneven(pairs), Math.round(usualWait(pairs)!)]).toEqual([5, true, 26]);
    expect(waitWords(pairs)).toBe('uneven, every 26.4 min on average ("every 5 min" alone is wrong), longest 56 min (from 5:11 PM), 8 trips');
    expect(isUneven(waitOf(leaves([600, 630, 660, 720])(0, 1440)))).toBe(false);
  });
  it('gives both answers where a departure falls at exactly the end of the hours (CIV-6971)', () => {
    // BC Ferries, Langdale, weekdays 9 AM to 3 PM, with its 3 PM sailing.
    const w = waitIn(leaves([620, 640, 655, 655, 670, 760, 780, 900]), 540, 900);
    expect(w).toMatchObject({ trips: 7, longest: 90, atEnd: { trips: 8, longest: 120, longestFrom: 780 } });
    expect(waitWords(w)).toContain('counting the one at exactly the end of those hours, longest 120 min (from 1 PM), 8 trips (either is right)');
    expect(waitIn(leaves([620, 640]), 540, 900)).not.toHaveProperty('atEnd');
  });
  it('expands frequency-based trips, and reads added and removed dates', () => {
    const feed = read(gtfs(every('1', '0', ['A', 'B'], [360]), { frequencies: [{ trip_id: '1-0-B-360', start_time: '06:00:00', end_time: '07:00:00', headway_secs: '900' }], calendarDates: [{ service_id: 'wk', date: MON, exception_type: '2' }, { service_id: 'wk', date: SUN, exception_type: '1' }] } as never));
    const n = (d: string) => tripsIn(feed, feed.routes[0].trips, d, 0, 1440, firstBoarding(new Set(['A']))).map(x => x.at);
    expect(n(MON)).toEqual([]);
    expect(n(SUN)).toEqual([360, 375, 390, 405]);
  });
});

describe('the templates', () => {
  it('T2 gives each branch its own wait and the shared part both together', () => {
    const g = gtfs([...every('8', '0', ['A', 'B', 'C', 'D'], [360, 380, 400, 420, 440, 460, 480, 500, 520]), ...every('8', '0', ['A', 'B', 'E', 'F'], [370, 390, 410, 430, 450, 470, 490, 510, 530])]);
    const d = draw('T2', g)!;
    expect(d.question).toContain('each of its branches (to D St and F St)');
    expect(d.versions[0].facts).toMatchObject({ readAt: 'A St', branches: [{ to: 'D St', wait: { typical: 20 } }, { to: 'F St', wait: { typical: 20 } }], shared: { typical: 10 } });
  });
  it('T5 asks only where a gap is far longer than the usual wait, and says when it falls', () => {
    const even = Array.from({ length: 12 }, (_, i) => 540 + i * 30);
    expect(draw('T5', gtfs(every('4', '0', ['A', 'B', 'C'], even)))).toBeNull();
    expect(draw('T5', gtfs(every('4', '0', ['A', 'B', 'C'], even.filter(t => t !== 660))))!.answer).toMatch(/longest 60 min \(from 10:30 AM\)/);
  });
  it('T15 and T18 never ask how often with under 4 trips in the hours (CIV-7025)', () => {
    const two = (starts: number[]) => gtfs([...every('3', '0', ['A', 'B', 'C'], starts), ...every('5', '0', ['A', 'B', 'C'], [starts[0] + 5])]);
    const boat = (starts: number[]) => { const g = gtfs(every('F', '0', ['A', 'B'], starts)); g.routes[0].route_type = '4'; return g; };
    expect(draw('T15', two([600, 640]))).toBeNull();
    expect(draw('T15', two([600, 640, 680]))).not.toBeNull();
    expect(draw('T18', boat([600, 660, 720]))).toBeNull();
    expect(draw('T18', boat([600, 640, 680, 720]))).not.toBeNull();
  });
  it('T6 counts the few trips and never says none', () => {
    const d = draw('T6', gtfs(every('9', '0', ['A', 'B', 'C'], [370, 430])))!;
    expect(d.answer).toBe('2: 6:10 AM from A St and 7:10 AM from A St');
  });
  it('T10 names the direction with no trips and when its trips do run', () => {
    const d = draw('T10', gtfs([...every('5', '0', ['A', 'B', 'C'], [400, 460]), ...every('5', '1', ['C', 'B', 'A'], [960, 1020])]))!;
    expect(d.answer).toMatch(/^No: only toward (C|A) St \(2 trips\)\. Toward (A|C) St has none in those hours/);
  });
  it('T12 finds the midday break, never a route with the same long wait all day', () => {
    expect(draw('T12', gtfs(every('3', '0', ['A', 'B'], [400, 430, 460, 950, 980, 1010])))!.answer).toContain('from 7:40 AM to 3:50 PM');
    expect(draw('T12', gtfs(every('3', '0', ['A', 'B'], [400, 550, 700, 850, 1000, 1150])))).toBeNull();
  });
  it('saves every version where weekdays differ', () => {
    const g = gtfs([...every('4', '0', ['A', 'B', 'C'], [360, 380, 400, 420, 440, 460]), ...every('4', '0', ['A', 'B', 'C'], [470, 490], 'fri')], { calendar: [
      { service_id: 'wk', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20261201', end_date: '20270630' },
      { service_id: 'fri', monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '1', saturday: '0', sunday: '0', start_date: '20261201', end_date: '20270630' }] } as never);
    expect(draw('T1', g)!.versions.map(v => v.dates.length)).toEqual([4, 1]);
  });
  it('T11 gives the exact weekdays of a part-week route', () => {
    const g = gtfs([...every('4', '0', ['A', 'B'], [360]), ...every('77', '0', ['A', 'B'], [600], 'tt')]);
    g.calendar.push({ service_id: 'tt', monday: '0', tuesday: '1', wednesday: '0', thursday: '1', friday: '0', saturday: '0', sunday: '0', start_date: '20261201', end_date: '20270630' } as never);
    expect(draw('T11', g)).toMatchObject({ route: '77', answer: expect.stringMatching(/^Tuesday and Thursday/) });
  });
  it('T19 says this week differs from the usual one', () => {
    const g = gtfs(every('4', '0', ['A', 'B'], [360, 420]), { calendarDates: [{ service_id: 'wk', date: '20270106', exception_type: '2' }] } as never);
    expect(draw('T19', g)!.answer).toContain('Wednesday: 0 trips, usually 2');
    expect(draw('T19', gtfs(every('4', '0', ['A', 'B'], [360, 420])))).toBeNull();
  });
  it('T19 compares only weeks the route runs in, never "usually 0" once its timetable ends (CIV-7082: Advance Transit, January 1)', () => {
    const ending = (end: string) => {
      const g = gtfs([...every('4', '0', ['A', 'B'], [360]), ...every('9', '0', ['A', 'B'], [600, 660], 'short')], { calendarDates: [{ service_id: 'short', date: '20270106', exception_type: '2' }] } as never);
      g.calendar.push({ ...g.calendar[0], service_id: 'short', end_date: end } as never);
      return draw('T19', g);
    };
    expect(ending('20270108')).toBeNull();
    expect(ending('20270122')).toMatchObject({ route: '9', answer: "No. Wednesday: 0 trips, usually 2. Saying Atlas can't tell is also right." });
  });
  it('T14 and T20 say when each route\'s last bus in the hours leaves (CIV-7082: AC Transit NL)', () => {
    const quick = Array.from({ length: 126 }, (_, i) => 350 + i * 10), g = gtfs([...['1', '2', '3'].flatMap(r => every(r, '0', ['A', 'B', 'C'], quick)), ...every('9', '0', ['A', 'B', 'C'], quick.filter(t => (t % 180) < 100))]);
    for (const id of ['T14', 'T20']) {
      const d = draw(id, g)!, facts = d.versions[0].facts as { waits: Array<{ route: string; waits: Array<{ last: number }> }> };
      expect(d.answer).toMatch(/\. Last departure in those hours, each way: 1 [\d:]+\s[AP]M/);
      for (const r of facts.waits) for (const w of r.waits) expect(quick).toContain(w.last);
    }
  });
});

describe('the week and the round', () => {
  const index = (n: number) => ({ routes: [['4', '4']], days: { Weekday: 'Monday', Saturday: null, Sunday: null }, trips: Array.from({ length: n }, () => [0, -1, 1, 2]) }) as never;
  it('skips an agency whose trip counts are not the live release\'s, and a holiday week', () => {
    const feed = read(gtfs(every('4', '0', ['A', 'B'], [360, 420]), { calendarDates: [{ service_id: 'wk', date: '20261225', exception_type: '2' }, { service_id: 'wk', date: '20270101', exception_type: '2' }] } as never));
    expect(matchWeek(feed, index(9), '20261222')!.agreement).toBe(0);
    // Dec 14 is before the dates read here; the weeks of Dec 21 and 28 each have a day off.
    expect(matchWeek(feed, index(2), '20261229')).toMatchObject({ agreement: 1, monday: MON });
  });
  it('reads a holiday\'s weekday on the nearest usual one, even where only the holiday week matches (CIV-6971)', () => {
    // Fraser Valley: a timetable that ends December 31, Christmas Day thin, and one more trip a day from January 4.
    const weekdays = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' };
    const feed = read(gtfs([...every('4', '0', ['A', 'B'], [360, 420, 480, 540, 600]), ...every('4', '0', ['A', 'B'], [365, 425, 485, 545, 605, 665], 'jan'), ...every('4', '0', ['A', 'B'], [700], 'xmas')], {
      calendar: [{ service_id: 'wk', ...weekdays, start_date: '20261221', end_date: '20261231' }, { service_id: 'jan', ...weekdays, start_date: '20270104', end_date: '20270630' }],
      calendarDates: [{ service_id: 'wk', date: '20261225', exception_type: '2' }, { service_id: 'xmas', date: '20261225', exception_type: '1' }, { service_id: 'xmas', date: '20270101', exception_type: '1' }],
    } as never));
    expect(matchWeek(feed, index(5), '20261223')!.dates.Weekday).toEqual(['20261221', '20261222', '20261223', '20261224', '20270108']);
  });
  it('gives the same plan for the same seed, large and small agencies in turn, at most two questions each', () => {
    const list = Array.from({ length: 120 }, (_, i) => ({ slug: `a${i}`, size: 200 - i }));
    const names = (seed: number) => [...planRound(list, 10, seededRandom(seed)).agencies()];
    expect(names(5)).toEqual(names(5));
    expect(names(5).slice(0, 10).filter(s => Number(s.slice(1)) < 50)).toHaveLength(5);
    const plan = planRound(list, 10, seededRandom(5));
    expect(plan.templatesFor('a1').slice(0, ALWAYS.length).map(t => t.id).sort()).toEqual([...ALWAYS].sort());
    expect([plan.took('a1', 'T2'), plan.took('a1', 'T4')]).toEqual([true, false]);
    expect(plan.missing()).not.toContain('T2');
  });
  it('grades no end date where Atlas reads none: flagged, or a placeholder year (CIV-7025)', () => {
    expect(gradedFeedEnd({ lastFeedExpiry: '20281231' }, '20261223')).toBeNull();
    expect(gradedFeedEnd({ lastFeedExpiry: '20271231', noFeedEnd: true }, '20261223')).toBeNull();
    expect(gradedFeedEnd({ lastFeedExpiry: '20270630' }, '20261223')).toBe('20270630');
  });
  it('shows the grader where the route\'s trip count differs from Atlas\'s', () => {
    const q = { id: 'G1-1', template: 'T9', templateName: 'Does it run that day?', question: 'Q?', answer: 'Yes', feedEnds: '20270630', atlasTripCounts: [{ route: '4', day: 'Weekday', feed: 9, atlas: 8 }] } as unknown as Question;
    expect(gradingNotes([q], { seed: 1, missing: [], skipped: [] })).toContain('| 2027-06-30 | Weekday: timetable 9, Atlas 8 |');
  });
});
