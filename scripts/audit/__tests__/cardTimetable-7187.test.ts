import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readCheckFeed } from '../card-timetable/gtfs';
import { judge, type AgencyTimetable, type CardLine } from '../card-timetable/judge';
import { readWords } from '../card-timetable/words';
import { cardLines } from '../card-timetable/lines';
import { emptyReport, addLine, mergeReports, summaryText, toCsv, brokenRun } from '../card-timetable/report';

/**
 * CIV-7187: the card-against-timetable check, proven by planting wrong answers. The made-up timetable, on weekdays at stop B:
 * route 1 to Harbour every 10 minutes from 6:00 to 8:50 (AM peak); in the evening, every 20 minutes from 7:00 until 8:40 PM;
 * three uneven trips late at night. Route 2 runs Saturdays only. Route 3 stops for two hours in the middle of the AM peak.
 */
const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
const weekday = [
  ...Array.from({ length: 18 }, (_, i) => 360 + i * 10),
  ...[1140, 1160, 1180, 1200, 1220, 1240],
  ...[1385, 1395, 1470],
];
async function zip(): Promise<Buffer> {
  const z = new JSZip();
  z.file('routes.txt', 'route_id,route_short_name,route_long_name\nr1,1,"Main, Street"\nr2,2,Hill\nr3,3,Gap\nr4,4,Fork\nr4a,4 A,Fork\n');
  z.file('stops.txt', 'stop_id,stop_name\nA,Depot\nB,Middle\nC,Harbour\n');
  z.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20261231\nsa,0,0,0,0,0,1,0,20260101,20261231\n');
  const trips = [...weekday.map((t, i) => ({ id: `t${i}`, route: 'r1', service: 'wk', start: t - 5 })), { id: 's', route: 'r2', service: 'sa', start: 600 }, ...[360, 370, 380, 390, 510, 520, 530].map(t => ({ id: `g${t}`, route: 'r3', service: 'wk', start: t - 5 })), ...Array.from({ length: 18 }, (_, i) => ({ id: `f${i}`, route: i % 2 ? 'r4a' : 'r4', service: 'wk', start: 355 + i * 10 }))];
  z.file('trips.txt', `route_id,service_id,trip_id,direction_id,trip_headsign\n${trips.map(t => `${t.route},${t.service},${t.id},0,Harbour`).join('\n')}\n`);
  // Stop B's time is left blank: the check places it between its neighbours (5 minutes after A, 5 before C).
  z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.flatMap(t => [
    `${t.id},${clock(t.start)},${clock(t.start)},A,1`, `${t.id},,,B,2`, `${t.id},${clock(t.start + 10)},${clock(t.start + 10)},C,3`,
  ]).join('\n')}\n`);
  return z.generateAsync({ type: 'nodebuffer' });
}

// The card code as it is, but for the one test of a card with no rows that says nothing.
const cardSays = vi.hoisted(() => ({ nothing: false }));
vi.mock('../../../shared/routeCardRows', async load => {
  const real = await load<typeof import('../../../shared/routeCardRows')>();
  return { ...real, buildRouteCardModel: (input: Parameters<typeof real.buildRouteCardModel>[0]) => ({ ...real.buildRouteCardModel(input), ...(cardSays.nothing ? { doesNotRun: true } : {}) }) };
});
vi.mock('../../../shared/routeCardNotices', async load => {
  const real = await load<typeof import('../../../shared/routeCardNotices')>();
  return { ...real, routeCardNotices: (input: Parameters<typeof real.routeCardNotices>[0]) => (cardSays.nothing ? {} : real.routeCardNotices(input)) };
});

let timetable: AgencyTimetable;
beforeAll(async () => {
  timetable = { feed: await readCheckFeed(await zip(), new Set(['B', 'C'])), releaseDate: '20260601', publishedRouteIds: new Set(['r1', 'r2', 'r3', 'r4']) };
});

const line = (words: string, over: Partial<CardLine> = {}): CardLine => ({
  day: 'Weekday', period: 'amPeak', routeId: 'r1', route: '1', directionId: 0, line: 'row', label: 'to Harbour', headsign: 'Harbour', words, stop: 'B', ownStop: true, alone: true, ...over,
});
const verdict = (words: string, over: Partial<CardLine> = {}) => judge(timetable, line(words, over));

describe('the check reads the timetable itself', () => {
  it('places a blank stop time between its neighbours, and counts no arrival at a last stop as a bus to board', () => {
    expect(timetable.feed.departures.get('B')![0]).toMatchObject({ min: 360, estimated: true });
    expect(timetable.feed.departures.get('C')).toBeUndefined();
    expect(timetable.feed.routes[0].longName).toBe('Main, Street');
    expect(timetable.feed.arrivals.get('C')!.length).toBeGreaterThan(0);
  });
});

describe('a right line agrees and a planted wrong one is caught', () => {
  const evening = { period: 'evening' as const };
  it.each<[string, string, Partial<CardLine>?]>([
    ['every 10 min', 'every 30 min'],
    ['every 20 min until 8:40 PM', 'every 20 min', evening],
    ['every 20 min until 8:40 PM', 'every 20 min until 10:15 PM', evening],
    ['every 20 min until 8:40 PM', 'every 8 min until 8:40 PM', evening],
    ['18 trips from 6–9 AM', '12 trips from 6–9 AM'],
    ['18 trips from 6–9 AM', '18 trips from 7–9 AM'],
    ['every 10 min', 'every 10 min from 7:30 AM'],
    ['every 10 min', 'every 10 min, with one 45 min gap'],
    ['every 10 min', 'Irregular'],
    ['Irregular', 'every 10 min', { period: 'late' }],
  ])('%s is right, %s is wrong', (right, wrong, over = {}) => {
    expect(verdict(right, over)).toEqual({ verdict: 'agrees' });
    expect(verdict(wrong, over).verdict).toBe('disagrees');
  });

  it('names the cause', () => {
    expect(verdict('every 5 min')).toMatchObject({ cause: 'shows buses more often than they come' });
    expect(verdict('every 30 min')).toMatchObject({ cause: 'shows buses less often than they come, another colour band', found: 'every 10 min (18 trips)' });
    expect(verdict('every 20 min', evening)).toMatchObject({ cause: 'service stops earlier and the line does not say' });
    expect(verdict('every 30 min', { stop: 'C' })).toMatchObject({ cause: 'the measuring stop only sets down' });
    expect(verdict('every 10 min', { day: 'Saturday', period: 'midday', routeId: 'r2', route: '2' })).toMatchObject({ cause: 'gives a frequency for a single trip' });
  });

  it('checks a "no trips" card against the trips that start', () => {
    const card = { line: 'card' as const, directionId: null, stop: null };
    expect(verdict('no trips', { ...card, day: 'Saturday', routeId: 'r2', route: '2' })).toEqual({ verdict: 'agrees' });
    expect(verdict('no trips', card)).toMatchObject({ verdict: 'disagrees', cause: 'says no trips where trips start' });
  });

  it('checks a card with no rows that says it runs, and a gap that runs past the part of the day', () => {
    const card = { line: 'card' as const, directionId: null, stop: null };
    expect(verdict('3 trips from 11 PM–1 AM', { ...card, period: 'late' })).toEqual({ verdict: 'agrees' });
    expect(verdict('2 trips from 7–9 AM', { ...card, day: 'Saturday', routeId: 'r2', route: '2' })).toMatchObject({ cause: 'says the route runs where no trip does' });
    expect(verdict('every 20 min until 8:40 PM, with one 145 min gap', { period: 'evening' })).toEqual({ verdict: 'agrees' });
  });

  it("reads a route card's own sentence where it has no rows, which gives hours and no count", () => {
    const card = { line: 'card' as const, directionId: null, stop: null, period: 'late' as const };
    expect(verdict('This route runs only from 11 PM–1 AM.', card)).toEqual({ verdict: 'agrees' });
    expect(verdict('This route runs only from 11–11:10 PM.', card)).toMatchObject({ cause: 'trips run outside the hours the line gives' });
    expect(verdict('Irregular', card)).toEqual({ verdict: 'agrees' });
    expect(verdict('Irregular', { ...card, day: 'Saturday', routeId: 'r2', route: '2', period: 'amPeak' })).toMatchObject({ cause: 'says the route runs where no trip does' });
  });

  it('counts a line it cannot judge as not checked, never as right', () => {
    for (const v of [
      verdict('every so often'), verdict('no data for this period'), verdict('every 10 min', { stop: null }),
      verdict('every 10 min', { stop: 'Z' }), verdict('every 10 min', { routeId: 'x', route: '9' }),
      verdict('every 10 min', { alone: false, headsign: 'Airport' }), verdict('every 10 min', { day: 'Sunday' }),
    ]) expect(v.verdict).toBe('notChecked');
  });
});

describe('what the check used to pass, or fail, wrongly', () => {
  const card = { line: 'card' as const, directionId: null, stop: null, period: 'late' as const };

  it('catches a hole in the middle of a part of the day that leaves the typical wait as it was', () => {
    const gapped = { routeId: 'r3', route: '3' };
    expect(verdict('every 10 min', gapped)).toMatchObject({ verdict: 'disagrees', cause: 'a long gap the line does not say', found: 'longest 120 min' });
    expect(verdict('every 10 min, with one 120 min gap', gapped)).toEqual({ verdict: 'agrees' });
  });

  it("checks the trips and hours a card with no rows gives", () => {
    expect(verdict('3 trips from 11 PM–1 AM', card)).toEqual({ verdict: 'agrees' });
    expect(verdict('40 trips from 11 PM–1 AM', card)).toMatchObject({ cause: 'the line counts more trips than run' });
    expect(verdict('2 trips from 11 PM–1 AM', card)).toMatchObject({ cause: 'the line counts fewer trips than run' });
    expect(verdict('3 trips from 11–11:10 PM', card)).toMatchObject({ cause: 'trips run outside the hours the line gives' });
  });

  it('reads counted early trips followed by a frequency, and checks the count', () => {
    expect(verdict('6 trips from 6–6:50 AM, then every 10 min from 7 AM')).toEqual({ verdict: 'agrees' });
    expect(verdict('4 trips from 6–6:50 AM, then every 10 min from 7 AM')).toMatchObject({ cause: 'the line counts fewer trips than board' });
  });

  it('does not agree with a line it has no buses to judge by', () => {
    const saturday = { day: 'Saturday', routeId: 'r2', route: '2' };
    expect(verdict('Irregular', { ...saturday, period: 'midday' })).toEqual({ verdict: 'notChecked', reason: 'too few buses to judge "Irregular"' });
    expect(verdict('every 20 min until 8:40 PM, then every 60 min', { period: 'evening' })).toEqual({ verdict: 'notChecked', reason: 'too few buses to judge the "then" part' });
    expect(verdict('Runs only from 7–9 AM', saturday)).toMatchObject({ verdict: 'disagrees', cause: 'gives hours where no bus boards' });
  });

  it('counts a lettered twin no card of its own shows with the route', () => {
    expect(verdict('every 10 min', { routeId: 'r4', route: '4' })).toEqual({ verdict: 'agrees' });
  });

  it('does not call a figure wrong where only arrivals can be read and they bear it out', () => {
    expect(verdict('every 10 min', { stop: 'C' })).toEqual({ verdict: 'notChecked', reason: 'the measuring stop only sets down, and the figure matches the buses arriving' });
  });

  it('fails a run that read or judged too little', () => {
    const run = (over: object) => ({ ...emptyReport('release-x', ''), agencies: 10, agrees: 90, disagrees: 10, ...over });
    expect(brokenRun(run({}))).toBeNull();
    expect(brokenRun(run({ unread: 1 }))).toBeNull();
    expect(brokenRun(run({ unread: 2 }))).toBe('2 of 10 agencies could not be read.');
    expect(brokenRun(run({ agrees: 0, disagrees: 0, notChecked: 100 }))).toBe('Only 0 of 100 lines could be judged.');
    expect(brokenRun(run({ agrees: 20, disagrees: 0, notChecked: 80 }))).toBe('Only 20 of 100 lines could be judged.');
  });
});

describe('words', () => {
  it('reads the shapes the card writes', () => {
    expect(readWords('At 6 AM, then every 15 min from 6:38 AM')).toMatchObject({ kind: 'every', low: 15, early: [360], from: 398 });
    expect(readWords('every 4 min until 9:18 AM, then every 16 min')).toMatchObject({ low: 4, thenEvery: 16 });
    expect(readWords('every 32 min, then every 17 from 4:37 PM')).toMatchObject({ beforeEvery: 32, low: 17, from: 997 });
    expect(readWords('every 8 min until 1:19–1:22 AM')).toMatchObject({ until: { from: 79, to: 82 } });
    expect(readWords('every 15–28 min on part of the route')).toMatchObject({ low: 15, high: 28 });
    expect(readWords('2\u00a0trips from 11 PM–1\u2060–\u2060AM')).toBeNull();
    expect(readWords('2 trips from 11\u00a0PM\u2060–\u20601\u00a0AM')).toMatchObject({ kind: 'trips', count: 2, spans: [{ from: 1380, to: 60 }] });
  });
});

describe('end to end, from a published route feature', () => {
  const feature = (every: number): GeoJSON.Feature => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: {
      routeId: 'r1', routeShortName: '1', directionId: 0, day: 'Weekday', headsign: 'Harbour', routeType: 3, tier: '10', headway: every,
      headwayByPeriod: { amPeak: every }, directionFilterHeadwayByPeriod: { amPeak: every }, routeFilterHeadwayByPeriod: { amPeak: every },
      headwayByPeriodSustained: { amPeak: true }, periodCoverageHeadway: { amPeak: every }, departuresByHour: { 6: 6, 7: 6, 8: 6 },
      stretchPeriodHeadway: { amPeak: every }, stretchPeriodSustained: { amPeak: true }, stretchRole: 'main', stretchCovers: ['main'],
      stretchMeta: { main: { refStop: 'B', stops: 3, trips: 27, period: { amPeak: every } }, tails: [] },
    },
  });
  const judged = (every: number) => cardLines([feature(every)]).filter(l => l.period === 'amPeak').map(l => ({ words: l.words, stop: l.stop, ...judge(timetable, l) }));

  it('judges what the card shows, and catches a planted wrong figure', () => {
    expect(judged(10)).toEqual([{ words: 'every 10 min', stop: 'B', verdict: 'agrees' }]);
    expect(judged(30)).toMatchObject([{ words: 'every 30 min', verdict: 'disagrees' }]);
  });
});

describe('a card that says nothing', () => {
  it('is counted as not checked, never left out', () => {
    cardSays.nothing = true;
    const lines = cardLines([{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { routeId: 'r1', routeShortName: '1', directionId: 0, day: 'Weekday', routeType: 3, headwayByPeriod: {}, departuresByHour: {} } }]);
    cardSays.nothing = false;
    expect(lines.length).toBeGreaterThan(0);
    expect(judge(timetable, lines[0])).toEqual({ verdict: 'notChecked', reason: 'the card says nothing for this part of the day' });
  });
});

describe('report', () => {
  it('adds the parts up, keeps counts only in the summary and the full list in the file', () => {
    const a = emptyReport('release-x', '2026-06-01T00:00:00Z'), b = emptyReport('release-x', '2026-06-01T00:00:00Z');
    addLine(a, 'elsewhere', line('every 30 min'), verdict('every 30 min'));
    addLine(b, 'somewhere', line('every 10 min'), verdict('every 10 min'));
    addLine(b, 'somewhere', line('?'), verdict('?'));
    const all = mergeReports([a, b]);
    expect(all).toMatchObject({ agrees: 1, disagrees: 1, notChecked: 1, byAgency: { somewhere: [1, 0, 1], elsewhere: [0, 1, 0] } });
    expect(summaryText(all)).toContain('**1 lines disagree** of 2 judged');
    expect(summaryText(all)).not.toMatch(/Harbour|somewhere|elsewhere/);
    expect(toCsv(all)).toContain('elsewhere,1,r1,Weekday,amPeak,0,row,to Harbour,every 30 min,B');
    expect(() => mergeReports([a, emptyReport('release-y', '')])).toThrow(/different releases/);
  });
});
