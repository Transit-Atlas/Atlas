import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { claimLines } from '../card-compare/claimLines';
import { changedLines, changesText, emptyChanges, judgeChanges } from '../card-timetable/changes';
import { compareLines } from '../card-timetable/closer';
import { readCheckFeed } from '../card-timetable/gtfs';
import type { AgencyTimetable, CardLine } from '../card-timetable/judge';
import type { StopCardCode } from '../stopCardDiffs';

/**
 * CIV-7307: wrong changes the first version passed, and a right one it failed. Route 7 boards at stop B every 10 minutes on
 * weekdays from 6:00 to 8:00, then stops for the day.
 */
const time = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
let timetable: AgencyTimetable;
beforeAll(async () => {
  const z = new JSZip();
  const trips = Array.from({ length: 13 }, (_, i) => 360 + i * 10);
  z.file('routes.txt', 'route_id,route_short_name,route_long_name\nr7,7,Early\n');
  z.file('stops.txt', 'stop_id,stop_name\nA,Depot\nB,Middle\nC,Harbour\n');
  z.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20261231\n');
  z.file('trips.txt', `route_id,service_id,trip_id,direction_id,trip_headsign\n${trips.map(t => `r7,wk,t${t},0,Harbour`).join('\n')}\n`);
  z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.flatMap(t => ['A', 'B', 'C'].map((s, i) => `t${t},${time(t - 5 + i * 5)},${time(t - 5 + i * 5)},${s},${i + 1}`)).join('\n')}\n`);
  timetable = { feed: await readCheckFeed(await z.generateAsync({ type: 'nodebuffer' }), new Set(['B'])), releaseDate: '20260601', publishedRouteIds: new Set(['r7']) };
});

const line = (words: string, over: Partial<CardLine> = {}): CardLine => ({
  day: 'Weekday', period: 'amPeak', routeId: 'r7', route: '7', directionId: 0, line: 'row', label: 'to Harbour', headsign: 'Harbour', words, stop: 'B', ownStop: true, alone: true, ...over,
});

describe('a removed line', () => {
  it('is further where buses run, however wrong it was', () => {
    expect(compareLines(timetable, line('every 30 min'), null).change).toBe('further');
  });

  it('is closer where the timetable shows no trip there', () => {
    expect(compareLines(timetable, line('every 10 min', { period: 'evening' }), null).change).toBe('closer');
  });
});

describe('a line blanked or made unreadable', () => {
  it.each(['', 'no data for this period', 'every so often'])('is further where it agreed: "%s"', words => {
    const right = 'every 10 min from 6 AM until 8 AM';
    expect(compareLines(timetable, line(right), line(words)).change).toBe('further');
  });

  it('is named in the report, not only counted', () => {
    const report = emptyChanges();
    judgeChanges(report, 'somewhere', timetable, changedLines([line('every 30 min')], [line('every so often')]));
    expect(report.total.notChecked).toBe(1);
    expect(report.lost).toHaveLength(1);
    expect(report.unchecked).toHaveLength(1);
    expect(changesText(report)).toContain('## Judged before, not now');
    expect(changesText(report)).toContain('route 7, Weekday, amPeak, to Harbour | every 30 min | every so often');
  });
});

describe('a right change', () => {
  it('is not called further because the line still leaves out that service stops early', () => {
    expect(compareLines(timetable, line('every 30 min'), line('every 10 min'))).toEqual({ change: 'closer', note: 'wait closer' });
  });
});

describe('a stop card line', () => {
  const code = (stops: string[], words: string) => ({
    normalize: () => undefined, text: () => words, reader: () => () => ({}),
    open: () => ({ cardSiblingIdsByAgency: { made: new Set(stops) } }),
    lines: () => [{ route: { shortName: '7' }, lines: [{ kind: 'destination', label: 'Harbour', headway: 10, limited: false, branch: { headsign: 'Harbour' } }] }],
  }) as unknown as StopCardCode;
  const feature = (routeId: string): GeoJSON.Feature => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { routeId, routeShortName: '7', directionId: 0, day: 'Weekday', routeType: 3, headwayByPeriod: {}, departuresByHour: {}, stopOrder: ['B'] },
  });
  const stop = (stopId: string): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { stopId } });
  const at = async (stopId: string, stops: string[], words: string) => (await claimLines('made', { type: 'FeatureCollection', features: [feature('r7'), feature('r7b'), stop(stopId)] }, null, false, code(stops, words)))
    .lines.find(l => l.stopCard && l.period === 'amPeak' && l.day === 'Weekday')!;

  it('is one line for the route ids that share its number, judged by all of them (CIV-7683)', async () => {
    expect(await at('B', ['B'], 'every 10 min')).toMatchObject({ routeId: 'r7', sameNumber: ['r7b'], words: 'every 10 min', stop: 'B' });
  });
  it("is judged at the platform its buses board at, where the opened one has none (CIV-7684)", async () => {
    const [before, after] = [await at('C', ['C', 'B'], 'every 30 min'), await at('C', ['C', 'B'], 'every 10 min')];
    expect(after.cardStops).toEqual(['C', 'B']);
    expect(compareLines(timetable, before, after).change).toBe('closer');
    expect(compareLines(timetable, { ...before, cardStops: undefined }, { ...after, cardStops: undefined }).change).not.toBe('closer');
  });
  it('is judged at the platform the card reads, not the first with a bus, whichever was opened (CIV-7684)', () => {
    // One 7:10 bus leaves platform A2; the rest leave B, every 10 minutes.
    const [early] = timetable.feed.departures.get('B')!, departures = new Map([...timetable.feed.departures, ['A2', [{ ...early, min: 430 }]]]);
    const t = { ...timetable, feed: { ...timetable.feed, departures, stopIds: new Set([...timetable.feed.stopIds, 'A2']) } };
    for (const cardStops of [['A2', 'B'], ['B', 'A2']]) {
      const at = (words: string) => line(words, { stop: cardStops[0], cardStops, stopCard: true });
      expect(compareLines(t, at('every 30 min'), at('every 10 min until 8:00 AM')).change).toBe('closer');
      expect(compareLines(t, at('every 10 min until 8:00 AM'), at('1 trip from 7–8 AM')).change).not.toBe('closer');
    }
  });
});

describe('a timetable that changes soon after the release date', () => {
  it('is not checked where the two timetables answer differently', async () => {
    const z = new JSZip();
    const old = Array.from({ length: 18 }, (_, i) => 360 + i * 10), next = [360, 390, 420, 450, 480, 510];
    const trips = [...old.map(t => ({ id: `o${t}`, t, service: 'old' })), ...next.map(t => ({ id: `n${t}`, t, service: 'new' }))];
    z.file('routes.txt', 'route_id,route_short_name,route_long_name\nr7,7,Early\n');
    z.file('stops.txt', 'stop_id,stop_name\nB,Middle\nC,Harbour\n');
    z.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nold,1,1,1,1,1,0,0,20260101,20260610\nnew,1,1,1,1,1,0,0,20260611,20261231\n');
    z.file('trips.txt', `route_id,service_id,trip_id,direction_id,trip_headsign\n${trips.map(t => `r7,${t.service},${t.id},0,Harbour`).join('\n')}\n`);
    z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.flatMap(t => [`${t.id},${time(t.t)},${time(t.t)},B,1`, `${t.id},${time(t.t + 5)},${time(t.t + 5)},C,2`]).join('\n')}\n`);
    const changing: AgencyTimetable = { ...timetable, feed: await readCheckFeed(await z.generateAsync({ type: 'nodebuffer' }), new Set(['B'])) };
    expect(compareLines(changing, line('every 10 min'), line('every 30 min'))).toMatchObject({ change: 'notChecked', note: expect.stringContaining('changes soon') });
    // Read once the old one is past, the same change is judged.
    expect(compareLines({ ...changing, releaseDate: '20260615' }, line('every 10 min'), line('every 30 min')).change).toBe('closer');
  });
});
