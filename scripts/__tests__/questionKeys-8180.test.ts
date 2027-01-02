/** CIV-8180: a question's key is read twice, saved as data, and dropped where the two readings or the timetable itself can't give one answer. */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { TOOLS } from '../../mcp/toolDefs';
import { unknownArguments } from '../../mcp/argumentCheck';
import { ctx, draw, every, gtfs, many, MON, read, SUN } from './fixtures/questionFeed';
import { checkKey, namesOneService, type Reading } from '../question-generator/keyCheck';
import { closeTo } from '../question-generator/criteria';
import { waitIn } from '../question-generator/feed';
import { waitWords, type Drawn } from '../question-generator/kit';
import { isReduced } from '../question-generator/matchWeek';
import { countDrops, gradingNotes, type Question } from '../question-generator/round';
import { TEMPLATES } from '../question-generator/templates';

const weekdays = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' };
const half = Array.from({ length: 30 }, (_, i) => 360 + i * 30);
const named = (g: GtfsData, names: Record<string, string>, more: Record<string, object> = {}) => { for (const s of g.stops) { s.stop_name = names[s.stop_id] ?? s.stop_name; Object.assign(s, more[s.stop_id]); } return g; };
/** Why a template's draws were dropped, and what it still asked. */
function tried(id: string, g: GtfsData, seeds = 60) {
  const why = new Set<string>(), asked: Drawn[] = [];
  for (let s = 1; s <= seeds; s++) { const d = TEMPLATES.find(t => t.id === id)!.draw({ ...ctx(g, s), drop: w => why.add(w) }); if (d) asked.push(d); }
  return { why: [...why], asked };
}
const DIFFER = 'the two readings of the timetable differ', UNNAMED = 'a route there can\'t be read from the timetable, or isn\'t in Atlas';

describe('five wrong keys planted on purpose are caught', () => {
  const g = gtfs([...every('4', '0', ['A', 'B', 'C', 'D'], half), ...every('4', '1', ['D', 'C', 'B', 'A'], half.map(t => t + 7)), ...every('4', '0', ['A', 'B'], [1270])]);
  const feed = read(g), right = () => structuredClone(many('T3', g).find(d => d.reads[0].times!.length > 5)!.reads);
  it('passes the right key', () => expect(checkKey(feed, right())).toBeNull());
  const plant = (change: (r: Reading) => void) => { const all = right(); all.forEach(change); return checkKey(feed, all); };
  it('a trip left out', () => expect(plant(r => { r.times!.splice(2, 1); r.wait = undefined; })).toBe(DIFFER));
  it('the other direction\'s buses counted too', () => expect(plant(r => { r.times = [...r.times!, ...r.times!.map(t => t + 7)]; r.wait = undefined; })).toBe(DIFFER));
  it('a wait its own times don\'t give', () => expect(plant(r => { r.wait!.typical = 15; })).toContain('its own times'));
  it('the wrong day', () => expect(plant(r => { r.date = SUN; })).toBe(DIFFER));
  it('a last trip that ends short of the place named', () => {
    const last = (at: number): Reading => ({ date: MON, what: 'firstLast', routes: ['4'], stops: [], toward: [['D']], each: true, start: 240, end: 1680, times: [360, at] });
    expect(checkKey(feed, [last(1230)])).toBeNull();
    expect(checkKey(feed, [last(1270)])).toBe(DIFFER);
  });
});

describe('the faults of December 24 and 25 that were still there', () => {
  it('T7 gives the last trip that gets there, and the later one that ends short (Berkshire, RCT)', () => {
    const d = draw('T7', gtfs([...every('21', '0', ['A', 'B', 'C'], [400, 900, 1310]), ...every('21', '0', ['A', 'B'], [1350]), ...every('21', '1', ['C', 'B', 'A'], [430, 930])]))!;
    expect(d.answer).toContain('toward C St: first 6:40 AM from A St, last 9:50 PM from A St (a later trip, 10:30 PM from A St, goes only to B St)');
    expect(d.criteria.mustMention).toEqual(['the 10:30 PM trip ends at B St, if it is called the last']);
  });
  it('reads one week and names it where the timetable changes, never calling it a weekday\'s (Westmoreland, December 31)', () => {
    const g = gtfs([...every('4', '0', ['A', 'B', 'C'], half, 'old'), ...every('4', '0', ['A', 'B', 'C'], half.map(t => t + 5), 'new')], { calendar: [{ service_id: 'old', ...weekdays, start_date: '20261201', end_date: '20270106' }, { service_id: 'new', ...weekdays, start_date: '20270107', end_date: '20270630' }] } as never);
    const d = draw('T3', g)!;
    expect(d.versions).toHaveLength(1);
    expect([d.question.endsWith(', in the week of January 11, 2027?'), d.criteria.week, d.answer.includes('Thursday')]).toEqual([true, '20270111', false]);
    // Dates from two weeks with a change between them (DCTA: Monday, December 21, and January 12 to 15) are never Monday against the rest.
    const t = TEMPLATES.find(x => x.id === 'T3')!, apart = () => gtfs([...every('4', '0', ['A', 'B', 'C'], half, 'old'), ...every('4', '0', ['A', 'B', 'C'], half.map(m => m + 5), 'new')], { calendar: [{ service_id: 'old', ...weekdays, start_date: '20261201', end_date: '20270110' }, { service_id: 'new', ...weekdays, start_date: '20270111', end_date: '20270630' }] as never }), g2 = apart();
    const two = Array.from({ length: 200 }, (_, i) => { const c = ctx(g2, i + 1); return t.draw({ ...c, dates: { Weekday: ['20270104', '20270112', '20270113', '20270114', '20270115'], Saturday: [], Sunday: [] } }); }).filter(x => x != null);
    expect(two.length).toBeGreaterThan(0);
    expect(two.every(x => x.versions.length === 1 && x.criteria.week != null)).toBe(true);
    // A Friday that always differs is still a weekday difference.
    const friday = gtfs([...every('4', '0', ['A', 'B', 'C'], half), ...every('4', '0', ['A', 'B', 'C'], half.slice(0, 20).map(t => t + 15), 'fri')]);
    friday.calendar.push({ service_id: 'fri', ...weekdays, monday: '0', tuesday: '0', wednesday: '0', thursday: '0', start_date: '20261201', end_date: '20270630' } as never);
    expect(draw('T1', friday)!.versions.map(v => v.dates.length)).toEqual([4, 1]);
    const right = many('T5', gtfs(every('4', '0', ['A', 'B', 'C'], half)));
    expect(right).toEqual([]);
  });
  it('never asks which routes where one can\'t be read (Fort Smith Midland, Broome 12)', () => {
    const quick = Array.from({ length: 126 }, (_, i) => 350 + i * 10), g = (blank: boolean) => {
      const x = gtfs(['1', '2', '3', '4', '5'].flatMap(r => every(r, '0', ['A', 'B', 'C'], quick)));
      if (blank) for (const s of x.stopTimes) if (s.trip_id.startsWith('5-') && s.stop_id === 'B') s.arrival_time = s.departure_time = '';
      return x;
    };
    for (const id of ['T13', 'T14', 'T15', 'T20']) { const { why, asked } = tried(id, g(true), 10); expect([id, why, asked.length]).toEqual([id, [UNNAMED], 0]); }
    for (const id of ['T14', 'T15', 'T20']) expect([id, tried(id, g(false), 60).asked.length > 0]).toEqual([id, true]);
    expect(read(g(true)).unread).toMatchObject([{ name: '5', why: 'blank times' }]);
  }, 30_000);
  it('T4 asks only where the buses from that stop go on to every place named (SLORTA 9S, Advance Transit)', () => {
    // Buses for F join after C, so nothing from B reaches it.
    const g = gtfs([...every('9S', '0', ['A', 'B', 'C', 'D'], [540, 600, 660, 720, 780]), ...every('9S', '0', ['C', 'E', 'F'], [570, 630, 690, 750])]);
    const { why, asked } = tried('T4', g, 300);
    expect(why).toContain('no bus from that stop goes on to a place it names');
    expect(asked.filter(d => d.question.includes('at B St'))).toEqual([]);
  });
  it('drops a question some of the same buses are left out of (YRT\'s "purple A", Dubuque, Beach Cities)', () => {
    const own = every('purple', '0', ['A', 'B', 'C', 'D'], half);
    expect(tried('T3', gtfs(own)).why).toEqual([]);
    const other = tried('T3', gtfs([...own, ...every('purple A', '0', ['A', 'B', 'C', 'D'], half.map(t => t + 10))]));
    expect([other.why, other.asked]).toEqual([[DIFFER], []]);
    expect([namesOneService('5', '5A'), namesOneService('5', '55'), namesOneService('Red', 'Redwood'), namesOneService('4', '4')]).toEqual([true, false, false, true]);
  });
  it('T2 takes two bays of one station for one end (Knoxville, C-Tran, Spokane)', () => {
    const g = (at: string) => named(gtfs([...every('8', '0', ['A', 'B', 'C'], half), ...every('8', '0', ['A', 'B', 'D'], half.map(t => t + 15))]), {}, { D: { stop_lat: at } });
    expect(draw('T2', g('43.0201'))).toBeNull();
    expect(draw('T2', g('43.03'))!.question).toContain('(to C St and D St)');
  });
  it('T8 never asks for the last bus where a stop of the same corner has a later one (exo\'s Newman / Dollard)', () => {
    const g = (out: string) => named(gtfs(every('28', '0', ['A', 'B', 'C', 'D', 'E'], [1410, 1430], 'sat')), { B: 'Newman / Dollard', D: out }, { D: { stop_lat: '43.0102' } });
    const at = (out: string) => tried('T8', g(out), 200).asked.filter(d => d.question.includes('leave Newman / Dollard on')).length;
    expect(at('Airlie / Dollard')).toBeGreaterThan(0);
    expect(at('Newman / Dollard (other side)')).toBe(0);
  });
  it('skips a few weeks with fewer trips than those before and after (Brampton, December 21), not a lasting change', () => {
    const on = (counts: Record<string, number>) => (d: string) => counts[d] ?? 0;
    const weeks = (...n: number[]) => on(Object.fromEntries(n.map((x, i) => [read(gtfs(every('4', '0', ['A', 'B'], [360]))).addDays('20270104', 7 * i), x])));
    expect([isReduced('20270111', weeks(5266, 5167, 5266)), isReduced('20270111', weeks(5266, 5167, 5167, 5266)), isReduced('20270111', weeks(5167, 5167, 5167, 5167, 5266)), isReduced('20270111', weeks(5266, 5167, 5167, 5167, 5167)), isReduced('20270111', weeks(5266, 5300, 5266))]).toEqual([true, true, false, false, false]);
    // Blacksburg's Sundays to January 10: 381 trips, then four at 237, then 381.
    expect(['20270111', '20270118', '20270125', '20270201', '20270208'].map(d => isReduced(d, weeks(381, 237, 237, 237, 237, 381)))).toEqual([true, true, true, true, false]);
  });
  it('T6 asks no direction on a loop (Arvin)', () => {
    const { why, asked } = tried('T6', gtfs(every('L', '0', ['A', 'B', 'C', 'A'], [400, 1000])));
    expect([why, asked]).toEqual([['a loop has no "toward"'], []]);
  });
  it('T11 leaves out a week with a holiday (B-Line, January 1)', () => {
    const g = gtfs([...every('4', '0', ['A', 'B'], [360]), ...every('77', '0', ['A', 'B'], [600], 'fri')], { calendarDates: [{ service_id: 'wk', date: '20270115', exception_type: '2' }] } as never);
    g.calendar.push({ service_id: 'fri', ...weekdays, monday: '0', tuesday: '0', wednesday: '0', thursday: '0', start_date: '20261201', end_date: '20270630' } as never);
    expect(draw('T11', g)!.answer).toMatch(/^Friday \(\d of the next \d full weeks\)/);
  });
  it('T17 never asks where two stops on the route have nearly the same name (Basin Transit\'s MV Country Market)', () => {
    const g = (name: string) => named(gtfs(every('15', '0', ['A', 'B', 'C', 'D', 'E'], [360, 420])), { B: 'MV Country Market NB', D: name }, { D: { stop_lat: '43.0102' } });
    expect(tried('T17', g('MV Country Market SB'), 200).why).toContain('two stops there have nearly the same name');
    expect(tried('T17', g('Park St'), 200).why).toEqual([]);
  });
  it('reads no time where every trip starts at midnight (Duke)', () => {
    const feed = read(gtfs([...every('LNC', '0', ['A', 'B'], [0]), ...every('4', '0', ['A', 'B'], [360])]));
    expect([feed.routes.map(r => r.name), feed.unread.map(u => [u.name, u.why])]).toEqual([['4'], [['LNC', 'only midnight']]]);
  });
  const steps = (from: number, to: number, by: number) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
  /** Three routes that plainly pass at every 10 to 20 minutes, and one more to judge. */
  const among = (x: ReturnType<typeof every>) => gtfs([...['1', '2', '3'].flatMap(r => every(r, '0', ['A', 'B', 'C'], steps(300, 1620, 10))), ...x]);
  function said(x: ReturnType<typeof every>, minutes: number, hours: string): string {
    const g = among(x), t20 = TEMPLATES.find(t => t.id === 'T20')!;
    for (let s = 1; s < 400; s++) {
      const d = t20.draw(ctx(g, s));
      if (!d?.question.includes(`every ${minutes} minutes`) || d.hours !== hours || d.day !== 'weekdays') continue;
      const v = d.versions[0].facts as { meets: string[]; either: string[] };
      return v.meets.includes('9') ? 'yes' : v.either.includes('9') ? 'either' : 'no';
    }
    return 'never asked';
  }
  it('T20 takes a route that stops partway through the hours for a no (STM 439)', () => {
    expect(said(every('9', '0', ['A', 'B', 'C'], steps(300, 1250, 10)), 15, 'from 7 PM to 11 PM')).toBe('no');
    expect(said(every('9', '0', ['A', 'B', 'C'], steps(300, 1620, 10)), 15, 'from 7 PM to 11 PM')).toBe('yes');
  }, 30_000);
  it('T20 takes a route plainly too slow one way for a no (STM 139)', () => {
    expect(said([...every('9', '0', ['A', 'B', 'C'], steps(300, 1620, 10)), ...every('9', '1', ['C', 'B', 'A'], steps(300, 1620, 30))], 15, 'from 9 AM to 3 PM')).toBe('no');
  }, 30_000);
  it('T20 takes a route at exactly the cut-off all through for a yes (UTA 601), and one a minute over it for either', () => {
    expect(said(every('9', '0', ['A', 'B', 'C'], steps(300, 1620, 20)), 20, 'from 9 AM to 3 PM')).toBe('yes');
    expect(said(every('9', '0', ['A', 'B', 'C'], steps(300, 1620, 21)), 20, 'from 9 AM to 3 PM')).toBe('either');
  }, 30_000);
  it('T2 says when a branch starts late in the hours (Edmonton 009)', () => {
    const d = many('T2', gtfs([...every('9', '0', ['A', 'B', 'C'], steps(360, 1200, 15)), ...every('9', '0', ['A', 'B', 'D'], steps(427, 1200, 15))])).find(q => q.hours === 'from 6 AM to 9 AM' && q.day === 'weekdays')!;
    expect(d.answer).toContain('none before 7:07 AM');
    expect(d.criteria.mustMention).toContain('nothing to D St before 7:07 AM');
  });
  it('T9 names every weekday a route runs, though the dates read miss some (Metrobus 9)', () => {
    const g = gtfs([...every('9', '0', ['A', 'B'], [360]), ...every('4', '0', ['A', 'B'], [400], 'sat'), ...every('4', '0', ['A', 'B'], [400])]), c = (seed: number) => ({ ...ctx(g, seed), dates: { ...ctx(g, seed).dates, Weekday: ['20270104', '20270105', '20270106'] } });
    const asked = Array.from({ length: 200 }, (_, s) => TEMPLATES.find(t => t.id === 'T9')!.draw(c(s + 1))).filter(d => d?.route === '9');
    expect([...new Set(asked.map(d => d!.answer))]).toEqual(['No. It runs Monday, Tuesday, Wednesday, Thursday and Friday.']);
  });
  it('T10 asks nothing of a loop whose last trip carries on past its end (Springfield 36)', () => {
    const route = (ends: string) => gtfs([...every('36', '0', ['A', 'B', 'C', 'D', ends], [600, 700, 800]), ...every('36', '1', ['A', 'B', 'C', 'D', ends, 'E'], [1135])]);
    expect(many('T10', route('A'))).toEqual([]);
    // The same trips, ending somewhere else, are asked about.
    expect(many('T10', route('F')).length).toBeGreaterThan(0);
  });
  it('the wait past the end of the hours is right to give, never required (Campbell River 4)', () => {
    const asked = many('T3', gtfs(every('4', '0', ['A', 'B', 'C'], [...steps(540, 820, 70), 963, 1033])), 200).filter(d => / the next after those hours leaves/.test(d.answer));
    expect(asked.length).toBeGreaterThan(0);
    for (const d of asked) { expect(d.criteria.mustMention.filter(m => m.startsWith('no departure'))).toEqual([]); expect(d.criteria.alsoRight.length).toBeGreaterThan(0); }
  });
  it('counts two buses in one minute as one departure (Dutchess D)', () => {
    expect(tried('T3', gtfs([...every('D', '0', ['A', 'B', 'C'], [902, 1052]), ...every('D', '0', ['A', 'B', 'C'], [902, 1052]).map(t => ({ ...t, id: `${t.id}x` }))]), 200).asked).toEqual([]);
  });
  it('gives the far longer wait that runs past the hours (Omaha 200)', () => {
    const times = [540, 550, 560, 570, 580, 590, 598, 930], w = waitIn((a, b) => times.filter(t => t >= a && t < b).map(at => ({ at, trip: {} as never, index: 0 })), 540, 900);
    expect(w.across).toEqual({ from: 598, to: 930, minutes: 332 });
    expect(waitWords(w)).toContain('the next after those hours leaves at 3:30 PM, 332 min after the last in them');
    expect(waitIn((a, b) => half.filter(t => t >= a && t < b).map(at => ({ at, trip: {} as never, index: 0 })), 540, 900)).not.toHaveProperty('across');
  });
});

describe('what is saved with each question', () => {
  const quick = Array.from({ length: 126 }, (_, i) => 350 + i * 10);
  const g = gtfs([...['1', '2', '3', '4'].flatMap(r => every(r, '0', ['A', 'B', 'C', 'D'], quick)), ...every('5', '0', ['A', 'B', 'C', 'D'], [400, 1000]), ...every('5', '1', ['D', 'C', 'B', 'A'], [430, 700, 1030]), ...every('6', '0', ['A', 'B', 'C', 'D'], half.filter(t => t !== 660)), ...every('7', '0', ['A', 'B', 'C', 'D'], [1445], 'sat')]);
  it('the key as data, and a tool call the tool accepts', () => {
    const seen = new Set<string>();
    for (const t of TEMPLATES) for (const d of many(t.id, g, 40)) {
      const tool = TOOLS.find(x => x.name === d.call.tool);
      expect([t.id, tool == null, unknownArguments(tool!.inputSchema as never, d.call.args)]).toEqual([t.id, false, []]);
      for (const need of ((tool!.inputSchema as { required?: string[] }).required ?? []).filter(x => !x.startsWith('question'))) expect(d.call.args).toHaveProperty(need);
      expect(d.criteria.wrongIf.length).toBeGreaterThan(0);
      if (d.reads.length) expect(checkKey(read(g), d.reads)).toBeNull();
      seen.add(t.id);
    }
    expect([...seen]).toEqual(expect.arrayContaining(['T1', 'T3', 'T6', 'T7', 'T8', 'T9', 'T14', 'T15', 'T17', 'T20']));
  }, 30_000);
  it('the range that counts as right, by the grader\'s own tolerances', () => {
    expect([closeTo(10), closeTo(20), closeTo(60)]).toEqual([[9, 11], [18, 22], [54, 66]]);
    expect(draw('T3', gtfs(every('4', '0', ['A', 'B', 'C'], half)))!.criteria.figures).toContainEqual({ what: 'usual wait', value: 30, from: 28, to: 32 });
  });
  it('marks a key Atlas disagrees with to be checked by hand, and never drops it; drops are listed by type and reason', () => {
    const drops = countDrops(), d = draw('T3', gtfs(every('4', '0', ['A', 'B', 'C'], half)))!;
    drops.add('T7', DIFFER); drops.add('T7', DIFFER); drops.add('T2', DIFFER);
    const q = { ...d, id: 'G1-1', template: 'T3', templateName: 'One stop', feedEnds: null, notes: ['Timetable copy x'], atlasTripCounts: [{ route: '4', day: 'Weekday', feed: 30, atlas: 28 }] } as unknown as Question;
    const text = gradingNotes([q], { seed: 1, missing: [], skipped: [], drops: drops.all });
    expect(text).toContain('**G1-1** (check the key by hand first)');
    expect(text).toContain(`| T2 | ${DIFFER} | 1 |\n| T7 | ${DIFFER} | 2 |`);
  });
});
