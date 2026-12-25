/** CIV-6875: the test question generator reads trips, waits and nights from the agency's own timetable, by Strategy's rules. */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { firstBoarding, isUneven, readFeed, tripsIn, usualWait, waitIn, waitOf, weekday } from '../question-generator/feed';
import { directionsOf, waitWords, type Ctx } from '../question-generator/kit';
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
    expect(d.answer).toMatch(/^No: only toward (C|A) St \(2 trips leave in those hours\)\. Toward (A|C) St has none in those hours/);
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

  describe('the December 24 round (CIV-7295)', () => {
    /** The template's questions over many seeds. */
    const many = (id: string, g: GtfsData) => Array.from({ length: 300 }, (_, s) => TEMPLATES.find(t => t.id === id)!.draw(ctx(g, s + 1))).filter(d => d != null);
    const renamed = (g: GtfsData, names: Record<string, string>, extra: Record<string, object> = {}) => { for (const s of g.stops) { s.stop_name = names[s.stop_id] ?? s.stop_name; Object.assign(s, extra[s.stop_id]); } return g; };
    it('T16 takes the middle of an even count of trips (Anchorage 40: 36 and 40 min are 38)', () => {
      const g = gtfs([...every('40', '0', ['A', 'B'], [540, 560, 840, 860])]);
      g.stopTimes.filter(s => s.stop_id === 'B').forEach((s, i) => { s.arrival_time = s.departure_time = clock([574, 594, 876, 900][i]); });
      const d = many('T16', g).find(x => x.question.includes('at 9 AM compared with 2 PM'))!;
      expect(d.answer).toBe('9 AM hour: 34 min (34 to 34, 2 trips); 2 PM hour: 38 min (36 to 40, 2 trips); difference 4 min');
    });
    it('T17 finds a stop whose name one side misspells (Akron 25), never one of another name', () => {
      const answers = (other: string) => [...new Set(many('T17', renamed(gtfs([...every('25', '0', ['A', 'B', 'C'], [360, 420]), ...every('25', '1', ['C', 'D', 'A'], [390, 450])]), { B: 'Thornton & Wolf Ledges', D: other }, { D: { stop_lat: '43.0101' } })).filter(d => d.question.includes('from C St stop at Thornton & Wolf')).map(d => d.answer))];
      expect(answers('Thronton & Wolf Ledges')).toEqual(['Yes, every trip from there (2 on most days).']);
      expect(answers('Thornton & Bear Ledges')).toEqual(['No, none of its 2 trips from there do.']);
    });
    it('T4 never asks for buses at a stop toward that same stop (Fraser Valley 66)', () => {
      const g = renamed(gtfs([...every('66', '0', ['A', 'B', 'C', 'D', 'E'], [540, 600, 700, 800]), ...every('66', '0', ['A', 'B', 'C'], [570, 650, 750])]), {});
      expect(many('T4', g).filter(d => d.question.includes('at C St toward'))).toEqual([]);
    });
    it('T5 says "every N" only where most waits are N (Vail EV: 10, then 20, then 30; TCAT 17)', () => {
      const from = (start: number, waits: number[]) => waits.reduce((t, w) => [...t, t[t.length - 1] + w], [start]);
      const asked = (waits: number[]) => many('T5', gtfs(every('EV', '0', ['A', 'B', 'C'], from(1141, waits)))).filter(d => d.hours === 'from 7 PM to 11 PM').length;
      expect(asked([10, 10, 10, 10, 10, 20, 20, 20, 30, 30])).toBe(0);
      expect(asked([3, 7, 6, 14, 29, 9])).toBe(0);
      expect(asked([10, 10, 10, 10, 10, 30, 10])).toBeGreaterThan(0);
    });
    it('T12 calls hourly service that thins to every two hours running, not stopped (Ben Franklin 170)', () => {
      expect(draw('T12', gtfs(every('170', '0', ['A', 'B'], [342, 402, 462, 522, 582, 702, 822, 882, 942, 1002, 1062])))).toBeNull();
    });
    it('T10 asks only where buses leaving and buses on the road give one answer (Suffolk 495)', () => {
      const back = every('495', '1', ['C', 'B', 'A'], [960, 1020]);
      // 8:50 AM: on the road at 9, but it left before.
      expect(many('T10', gtfs([...every('495', '0', ['A', 'B', 'C'], [530]), ...back])).filter(d => d.hours === 'from 9 AM to 3 PM')).toEqual([]);
      expect(many('T10', gtfs([...every('495', '0', ['A', 'B', 'C'], [530, 600]), ...back])).find(d => d.hours === 'from 9 AM to 3 PM')!.answer).toMatch(/^No: only toward C St \(1 trip leaves in those hours; 2 are on the road in them, and either count is right\)/);
    });
    it('T13 rarely asks where nothing runs from 2 to 5 AM, and finds the day that has something', () => {
      expect(many('T13', gtfs(every('4', '0', ['A', 'B'], [360]))).length).toBeLessThan(30);
      const night = many('T13', gtfs([...every('4', '0', ['A', 'B'], [360]), ...every('N', '0', ['A', 'B'], [1600], 'sat')]));
      expect(night).toHaveLength(300);
      expect(night[0].answer).toBe('route N (1 trips)');
    });
    it('says a bare bay code with its station, or the trip\'s sign, and never asks at one (Centro B13)', () => {
      const g = renamed(gtfs(every('76', '0', ['A', 'B', 'C'], [1445], 'sat')), { C: 'B13' });
      for (const t of g.trips) t.trip_headsign = 'Downtown Hub';
      expect(draw('T8', g)!.answer).toContain('toward Downtown Hub (bay B13)');
      const h = renamed(gtfs(every('76', '0', ['B', 'C', 'D'], [1445], 'sat')), { B: 'B13', C: 'A1' }, {});
      expect(many('T8', h)).toEqual([]);
    });
  });

  describe('each way by itself (CIV-7294)', () => {
    /** Stops where they really are: [id, name, lat, lon]. */
    const placed = (trips: T[], stops: Array<[string, string, number, number]>) => gtfs(trips, { stops: stops.map(([id, name, lat, lon]) => ({ stop_id: id, stop_name: name, stop_lat: String(lat), stop_lon: String(lon) })) } as never);
    const ways = (g: GtfsData) => { const c = ctx(g); return [...directionsOf(c, c.routes[0])!.values()].map(t => t.map(x => x.id).sort()); };
    // Sunshine CONN-EX#1's own stops, both ways filed as direction 0.
    const CONN: Array<[string, string, number, number]> = [['43', 'CHURCH (S-R 206)', 29.756657, -81.312608], ['54', 'MAIN LIBRARY (NORTH) US 1', 29.90993, -81.321891], ['49', 'GOVERNMENT CENTER', 29.938167, -81.335842], ['50', 'PUBLIX ( PALENCIA', 30.012271, -81.390224]];
    const conn = (route: string, toChurch: number[], toPublix: number[]) => placed([...every(route, '0', ['50', '49', '54', '43'], toChurch.map(t => t - 10), 'sat'), ...every(route, '0', ['43', '54', '49', '50'], toPublix.map(t => t - 20), 'sat')], CONN);
    it('tells two ways filed under one direction apart by where trips start and end', () => {
      expect(ways(conn('CONN-EX#1', [545, 700, 840], [665, 805])).map(w => w.length)).toEqual([3, 2]);
      // Government Center on a Saturday, both ways together: "every 70 min, longest 120". Each way has under four buses, so nothing is asked.
      expect(draw('T5', conn('CONN-EX#1', [545, 700, 840], [665, 805]))).toBeNull();
    });
    it('files a short turn with the way it runs, by its end or its stops (Blacksburg CRC)', () => {
      const g = placed([
        ...every('CRC', '0', ['1713', '1703', '1723', '1724', '8116'], [600, 624, 648]), ...every('CRC', '0', ['8116', '1723', '1724', '1711', '1649', '1650', '1713'], [612, 636]),
        ...every('CRC', '0', ['1649', '1650', '1713'], [555]), ...every('CRC', '0', ['1713', '1703', '8002'], [1360]),
      ], [['1713', 'Research Ctr/N Knollwood Nbnd', 37.20264, -80.40586], ['1703', 'x', 37.204, -80.407], ['1723', 'Innovation/Smoot Ebnd', 37.20869, -80.41827], ['1724', 'y', 37.2088, -80.417], ['8116', 'Orange Bay 16', 37.23085, -80.42697], ['1711', 'Research Ctr/Rimrock Sbnd', 37.19607, -80.40396], ['1649', 'Blacksburg Transit', 37.19678, -80.39428], ['1650', 'z', 37.1975, -80.396], ['8002', 'Maroon Bay 2', 37.23189, -80.42476]]);
      expect(ways(g)).toEqual([['CRC-0-8002-1360', 'CRC-0-8116-600', 'CRC-0-8116-624', 'CRC-0-8116-648'], ['CRC-0-1713-555', 'CRC-0-1713-612', 'CRC-0-1713-636']]);
    });
    it('keeps branches from one end, a trip that carries on, and a loop in one direction, and joins strays to the other direction', () => {
      const g = (trips: T[]) => ways(gtfs(trips)).map(w => w.length);
      expect(g([...every('4', '0', ['C', 'B', 'A'], [360, 380]), ...every('4', '0', ['C', 'D', 'E'], [370])])).toEqual([3]);
      expect(g([...every('4', '0', ['A', 'B', 'C'], [360, 380]), ...every('4', '0', ['C', 'D', 'E'], [370])])).toEqual([3]);
      expect(g([...every('4', '0', ['A', 'B', 'C', 'A'], [360, 380]), ...every('4', '0', ['A', 'B', 'C'], [370])])).toEqual([3]);
      expect(g([...every('4', '0', ['A', 'B', 'C'], [360, 380]), ...every('4', '0', ['C', 'B', 'A'], [370]), ...every('4', '1', ['C', 'B', 'A'], [390, 410])])).toEqual([2, 3]);
    });
    it('T12 calls no route broken because its two ways leave a stop close together (Sunshine CONN-EX#2)', () => {
      const north = [385, 540, 695, 870, 1025, 1145].map(t => t - 20), south = [420, 575, 730, 835, 990, 1180].map(t => t - 10);
      expect(draw('T12', placed([...every('CONN-EX#2', '0', ['43', '54', '49', '50'], north), ...every('CONN-EX#2', '0', ['50', '49', '54', '43'], south)], CONN))).toBeNull();
    });
    it('T20 never lists a route every 24 min each way as every 20 or better (Blacksburg CRC)', () => {
      const all = (n: number, from = 350) => Array.from({ length: Math.ceil(1260 / n) }, (_, i) => from + i * n);
      const g = gtfs([...['1', '2', '3'].flatMap(r => every(r, '0', ['A', 'B', 'C'], all(8))), ...every('CRC', '0', ['A', 'B', 'C'], all(24)), ...every('CRC', '0', ['C', 'B', 'A'], all(24, 355))]);
      for (let s = 1; s < 60; s++) {
        const d = TEMPLATES.find(t => t.id === 'T20')!.draw(ctx(g, s));
        if (d?.question.includes('every 20 min') || d?.question.includes('every 15 min')) { expect((d.versions[0].facts as { meets: string[] }).meets).toEqual(['1', '2', '3']); return; }
      }
      throw new Error('no T20 drawn');
    });
    it('T17 answers each way by itself, never "half its trips" (Suffolk 6)', () => {
      const g = gtfs([...every('6', '0', ['A', 'B', 'C', 'D'], [360, 420, 480]), ...every('6', '1', ['D', 'E', 'B', 'A'], [390, 450])]);
      const got = Array.from({ length: 400 }, (_, s) => TEMPLATES.find(t => t.id === 'T17')!.draw(ctx(g, s + 1))).find(d => d?.question === "Does Test Transit's route 6 from B St stop at C St?");
      expect(got!.answer).toBe('It depends on the way: toward D St, all 3 trips; toward A St, none of 2 trips.');
    });
    it('T8 reads every pass of a stop (Athens OWL drives its loop twice a trip)', () => {
      // Leaves Congress & Washington (C) at 1:48 AM, and again 30 min later on the same trip.
      const g = gtfs([...every('OWL', '0', ['A', 'B', 'C', 'A', 'B', 'C', 'A'], [1408, 1528], 'sat')]);
      const got = Array.from({ length: 400 }, (_, s) => TEMPLATES.find(t => t.id === 'T8')!.draw(ctx(g, s + 1))).find(d => d?.question.includes('leave C St'));
      expect(got!.answer).toMatch(/^2:18 AM/);
    });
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
    expect(matchWeek(feed, index(5), '20261223')!.dates.Weekday).toEqual(['20261221', '20261222', '20261223', '20270107', '20270108']);
  });
  it('never reads December 24 to 26, even where that is the week Atlas read, and drops a day the feed has no ordinary week for (CIV-7295)', () => {
    const daily = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
    const days = { routes: [['4', '4']], days: { Weekday: 'Thursday', Saturday: 'Saturday', Sunday: 'Sunday' }, trips: [[0, -1, 7, 2], [0, -1, 7, 2]] } as never;
    const dates = (from: string, to: string) => matchWeek(read(gtfs(every('4', '0', ['A', 'B'], [360, 420]), { calendar: [{ service_id: 'wk', ...daily, start_date: from, end_date: to }] } as never)), days, '20261224')!;
    expect(dates('20261221', '20270110')).toMatchObject({ monday: '20261221', dates: { Weekday: ['20261221', '20261222', '20261223', '20270107', '20270108'], Saturday: ['20270102'], Sunday: ['20261227'] } });
    expect(dates('20261221', '20261227').dates).toEqual({ Weekday: ['20261221', '20261222', '20261223'], Saturday: [], Sunday: ['20261227'] });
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
