/** CIV-7530: a schedule line ends at its direction's last bus, though that bus's stretch has no first time saved (its first leaves before the day's hours). Rows from release-my307ee9. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { memoryStore } from '../shared/mcpMemoryStore';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { busesEachWay, cardModelFor, cardPeriodFor, lastsOfDirections, listWordsLeaving, scheduleOf, serviceEndsIn, tripWaysAfter } from './atlasData/cardLines';
import { lastBusesOf } from './lastBuses';
import { listFigure } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/last-bus-7530.json'), 'utf8')) as Record<string, RouteRows['rows']>;
const line = (route: string, period: 'amPeak' | 'pmPeak' | 'evening' | 'late' | 'overnight') => cardPeriodFor({ rows: rows[route] }, period, undefined, id => id);

/** The most lines one direction of the card has. */
const cardDirectionsOf = (r: RouteRows['rows'], period: 'pmPeak') => Math.max(...cardPeriodFor({ rows: r }, period).cardLines.map(d => d.lines.length));

describe("a direction's last bus", () => {
  it('CTA 28 weekday evening: buses run past 11 PM, though the branch from Union Station ends at 7:02', () => {
    const { schedule } = line('cta28', 'evening');
    expect(schedule).toContain('to Olive-Harvey College: Every 14 min from 7 PM to 11 PM');
    expect(schedule).not.toContain('7:02 PM');
  });
  it('CTA 6 weekday late: to its 1:30 AM bus, not to 2 AM, and the stop is named', () => {
    const { schedule, cardLines } = line('cta6', 'late');
    expect(schedule).toContain('to 79th Street & Lake Shore Drive: Every 16 min from 11 PM to 1:30 AM');
    expect(cardLines[0].readAt).toBe('1658');
  });
  it('CTA 9 overnight: runs all night, so its day ending at 4:52 AM is no last bus', () => {
    expect(line('cta9', 'overnight').schedule).toBe('Every 31 min from 2 AM to 6 AM');
  });
  it('and keeps its wait where that last is only an arrival: it is where the day\'s count ends (the Staten Island Ferry, every 30 min all night)', () => {
    // A ride of 25 min: the last counted gets in at 4:52 AM and leaves at 4:27, 93 min before 6 AM.
    const leaving = { trips: Array.from({ length: 12 }, (_, i) => ({ there: 1732 - 31 * (i - 3), leaves: 1707 - 31 * (i - 3), from: 'Pier' })) };
    const buses = { boarded: () => null, leaving: () => leaving, leavingLine: () => leaving, later: () => null, trips: () => ({ value: '8 trips from 2 AM to 5:30 AM', stops: ['Pier'] }), say: () => '' };
    expect(cardPeriodFor({ rows: rows.cta9 }, 'overnight', undefined, id => id, buses as never).schedule).toBe('Every 31 min from 2 AM to 6 AM');
  });
  it('a night route that stops before 5 AM ends at its last bus (TTC 352 to Sunnybrook; made from CTA 9 without its 5 AM hour)', () => {
    const made = JSON.parse(JSON.stringify(rows.cta9), (k, v) => (k === 'departuresByHour' && v ? Object.fromEntries(Object.entries(v).filter(([h]) => h !== '5' && h !== '29')) : v)) as RouteRows['rows'];
    expect(JSON.stringify(made)).not.toBe(JSON.stringify(rows.cta9));
    expect(cardPeriodFor({ rows: made }, 'overnight', undefined, id => id).schedule).toMatch(/to 4:\d\d AM/);
  });
  it('CTA 21 on Sunday: from its first bus at 6:12 AM, though a branch has one at 12:20 AM and then none until 9:02', () => {
    expect(line('cta21Sunday', 'amPeak').schedule).toContain('to 25th Street & Michigan: Every 20 min from 6:12 AM to 9 AM');
  });
  it('the same where the branch\'s own day starts later in the route\'s first hour (made up from CTA 21: 6:12 and 6:40)', () => {
    // The same stretch on the Pulaski branch's own row, given a bus in the 6 o'clock hour.
    const made = rows.cta21Sunday.map(r => (r.headsign !== 'Cermak & Pulaski' ? r : JSON.parse(JSON.stringify(r), (_k, v) => (v?.span?.last != null && v.span.first == null ? { ...v, departuresByHour: { 6: 1, ...v.departuresByHour } } : v)))) as RouteRows['rows'];
    expect(JSON.stringify(made)).not.toBe(JSON.stringify(rows.cta21Sunday));
    expect(cardPeriodFor({ rows: made }, 'amPeak', undefined, id => id).schedule).toContain('to 25th Street & Michigan: Every 20 min from 6:12 AM to 9 AM');
  });
  it('a last just before midnight may be only where the file\'s day ends (Staten Island Ferry, made from CTA 6): no end is given', () => {
    const at = (last: number) => JSON.parse(JSON.stringify(rows.cta6), (_k, v) => (v && typeof v === 'object' && v.last === 1530 ? { ...v, last } : v)) as RouteRows['rows'];
    const late = (last: number) => cardPeriodFor({ rows: at(last) }, 'late', undefined, id => id).schedule;
    expect(late(1435)).toContain('to 79th Street & Lake Shore Drive: Every 16 min from 11 PM to 2 AM');
    expect(late(1450)).toContain('to 79th Street & Lake Shore Drive: Every 16 min from 11 PM to 12:10 AM');
  });
  it('nor is a branch\'s earlier last the end then (MiWay 14, last at 11:25 PM, read "to 6:23 PM"; made from CTA 28)', () => {
    const made = JSON.parse(JSON.stringify(rows.cta28), (_k, v) => (v && typeof v === 'object' && v.last > 1440 && v.first == null ? { ...v, last: 1405 } : v)) as RouteRows['rows'];
    expect(JSON.stringify(made)).not.toBe(JSON.stringify(rows.cta28));
    expect(cardPeriodFor({ rows: made }, 'evening', undefined, id => id).schedule).toContain('to Olive-Harvey College: Every 14 min from 7 PM to 11 PM');
  });
  it('SEPTA 52 on Saturday: past a branch\'s last bus at 6:47 PM', () => {
    expect(line('septa52Saturday', 'pmPeak').schedule).toBe('Every 10 min from 3 PM to 7 PM');
  });
});

/** CTA 6's row (its direction, stop and last), with a timetable of these trips: sign, start, time at the row's stop (null where it doesn't call), and whether it ends there. */
describe('the route\'s card, kept while its words are read', () => {
  it('is made once for each part of the day, and again for another route or other direction names', () => {
    const [a, b] = Object.values(rows).slice(0, 2).map(r => ({ rows: r })), late = cardModelFor(a, 'late'), words = JSON.stringify(late);
    expect(late).not.toBeNull();
    expect(cardModelFor(a, 'late')).toBe(late);
    expect(cardModelFor(a, 'evening')).not.toBe(late);
    expect(cardModelFor(a, 'late')).toBe(late);
    expect(cardModelFor(a, 'late', {})).not.toBe(late);
    expect(JSON.stringify(cardModelFor(b, 'late'))).not.toBe(words);
    expect(JSON.stringify(cardModelFor(a, 'late'))).toBe(words);
  });
  it('lists read after others give the same words as read alone', () => {
    const words = (order: string[]) => Object.fromEntries(order.map(k => [k, (['evening', 'late', 'overnight'] as const).map(p => listFigure({ rows: rows[k] } as RouteRows, p))]));
    const keys = Object.keys(rows);
    expect(words([...keys].reverse())).toEqual(words(keys));
  });
});

describe('the last bus people can board, and the later ones from other stops', () => {
  const { dirId, stop, last } = lastsOfDirections(rows.cta6)[0];
  type Made = Array<[sign: string, start: number, at: number | null, ends?: true, more?: { again?: number; dropOnly?: true; shut?: true; days?: number }]>;
  const busesOf = async (trips: Made, day: 'Weekday' | 'Saturday' = 'Weekday', from = rows.cta6) => {
    const signs = [...new Set(trips.map(t => t[0]))];
    const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Start', stop, 'End'], routes: [['6', '6']], headsigns: signs, tripDirections: trips.map(() => dirId),
      trips: trips.map(([sign, start, at, ends, more]) => [0, signs.indexOf(sign), more?.days ?? 1, [0, start, start, ...(at == null ? [] : [1, at, at]), ...(more?.again ? [0, more.again - 9, more.again - 9, 1, more.again, more.again] : []), ...(ends ? [] : [2, (more?.again ?? at ?? start) + 9, (more?.again ?? at ?? start) + 9])]]) as Timetable['trips'],
      noPickup: trips.flatMap((t, i) => (t[4]?.dropOnly ? [i, 1] : t[4]?.shut ? [i, 0] : [])) };
    const { index, shards } = splitTimetable(t);
    data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
    return (await lastBusesOf({ slug: 'x' } as never, { rows: from }, day, ['6'], 'buses'))!;
  };
  const lateLine = async (trips: Made, day: 'Weekday' | 'Saturday' = 'Weekday', part: 'late' | 'evening' = 'late', from = rows.cta6) => cardPeriodFor({ rows: from }, part, undefined, id => id, await busesOf(trips, day, from)).schedule!;
  it('says so where trips leave later from other stops, with where they go and the last one', async () => {
    const said = await lateLine([['Far End', last - 60, last - 30], ['Far End', last - 30, last], ['Garage', last + 3, null], ['Garage', last + 15, null]]);
    expect(said).toMatch(/to 1:30 AM;.*\. Other buses on this route leave later from other stops, toward Garage; the last leaves at 1:45 AM\.$/);
    expect(await lateLine([['Far End', last - 30, last]])).not.toContain('Other buses');
    // Named as the card names a destination, not in the file's capitals (Calgary 9).
    expect(await lateLine([['Far End', last - 30, last], ['DALHOUSIE STATION', last + 15, null]])).toContain('toward Dalhousie Station;');
    // The rows' last isn't this trip's: it calls at the stop itself, so it isn't one that leaves from other stops.
    expect(await lateLine([['Far End', last - 30, last], ['Far End', last + 5, last + 20]])).not.toContain('Other buses');
    // The line's own last bus, further along its route, is not a later one.
    expect(await lateLine([['Far End', last - 30, last], ['Garage', last + 15, null]])).toMatch(/toward Garage; the last leaves at 1:45 AM\.$/);
  });
  it('reads each of a trip\'s calls at a stop its loop passes twice', async () => {
    expect(await lateLine([['Loop', last - 65, last - 60, undefined, { again: last }], ['Garage', last + 15, null]])).toMatch(/to 1:30 AM;.*toward Garage; the last leaves at 1:45 AM\.$/);
  });
  it('counts a later bus the file writes as the next morning\'s (1:45 AM as 1:45), but not one after a wait of over 90 minutes', async () => {
    expect(await lateLine([['Far End', last - 30, last], ['Garage', last + 15 - 1440, null]])).toMatch(/toward Garage; the last leaves at 1:45 AM\.$/);
    expect(await lateLine([['Far End', last - 30, last], ['Garage', last + 95 - 1440, null]])).not.toContain('Other buses');
  });
  it('reads a weekend night\'s later buses from the next day\'s timetable, not from the night before (CTA 21 on Sunday: 12:14 AM, not Saturday night\'s 12:16)', async () => {
    const line: Array<['Far End', number, number, undefined, { days: number }]> = [['Far End', last - 30, last, undefined, { days: 2 }]];
    const said = await lateLine([...line, ['Garage', last + 16 - 1440, null, undefined, { days: 2 }], ['Garage', last + 14 - 1440, null, undefined, { days: 4 }]], 'Saturday');
    expect(said).toMatch(/toward Garage; the last leaves at 1:44 AM\.$/);
    expect(await lateLine([...line, ['Garage', last + 16 - 1440, null, undefined, { days: 2 }]], 'Saturday')).not.toContain('Other buses');
    // One that people can board here as well isn't from another stop.
    expect(await lateLine([...line, ['Garage', last + 14 - 1440, last + 20 - 1440, undefined, { days: 4 }]], 'Saturday')).not.toContain('Other buses');
  });
  it('ends a weekend line at this night\'s last bus, never the night before\'s (LIRR 10 on Sunday: 1:51 AM, not Saturday night\'s 1:54)', async () => {
    const evening: Array<['Far End', number, number, undefined, { days: number }]> = [['Far End', 1200, 1210, undefined, { days: 6 }], ['Far End', last - 30, last, undefined, { days: 2 }]];
    const before: ['Far End', number, number, undefined, { days: number }] = ['Far End', last - 1440 - 10, last - 1440 + 14, undefined, { days: 2 }];
    expect(await lateLine([...evening, before], 'Saturday')).toMatch(/to 1:30 AM/);
    // The next day's file holds a later one that is this night's.
    expect(await lateLine([...evening, before, ['Far End', last - 1440 - 5, last - 1440 + 9, undefined, { days: 4 }], ['Far End', 600, 610, undefined, { days: 4 }]], 'Saturday')).toMatch(/to 1:39 AM/);
  });
  it('does not carry a weekend line over a wait of more than 90 minutes to the next day\'s first bus (CTA 76 on Sunday: to 10:22 PM, then a bus at 12:07 AM)', async () => {
    const evening = JSON.parse(JSON.stringify(rows.cta6).replace(new RegExp(`:${last}\\b`, 'g'), ':1320')) as typeof rows.cta6;
    const said = await lateLine([['Far End', 1310, 1320, undefined, { days: 2 }], ['Far End', 20, 30, undefined, { days: 4 }], ['Far End', 600, 610, undefined, { days: 6 }]], 'Saturday', 'evening', evening);
    expect(said).toMatch(/to 10 PM/);
  });
  it('reads a night from every trip, also ones nobody can board at their first stop (SEPTA 23 on Saturday: a bus every 40 minutes past 6 AM)', async () => {
    const early = [100, 180, 260, 340, 420].map(t => ['Far End', t, t + 10, undefined, { days: 6, shut: true }] as ['Far End', number, number, undefined, { days: number; shut: true }]);
    expect(await lateLine([['Far End', last - 30, last, undefined, { days: 6 }], ...early], 'Saturday')).not.toMatch(/to 1:30 AM/);
  });
  it('from 2 to 6 AM ends a weekend line by the day\'s own early buses, as its figures there do (TTC 345 on Sunday: every 30 min to 6 AM, not to Monday morning\'s last)', async () => {
    const at = (t: number, days: number) => ['Far End', t - 10, t, undefined, { days }] as Made[number];
    const buses = await busesOf([at(1210, 6), at(last, 2), ...[100, 130, 160, 190, 220, 250, 280, 310, 340, 370, 400].map(t => at(t, 2)), at(100, 4), at(600, 4)], 'Saturday');
    expect(buses.boarded(dirId, stop, last, 'late')?.last).toBe(100 + 1440);
    expect(buses.boarded(dirId, stop, last, 'overnight')?.last).toBe(Infinity);
  });
  it('from 2 to 6 AM names the later buses from other stops from the day\'s own file too (TTC 336 on Saturday: to 4:55 AM, then 5:07 and 5:22 from elsewhere)', async () => {
    const at = (t: number, days: number) => ['Far End', t - 10, t, undefined, { days }] as Made[number], garage = (t: number) => ['Garage', t, null, undefined, { days: 2 }] as Made[number];
    const buses = await busesOf([at(1210, 6), at(last, 2), ...[130, 190, 250, 295].map(t => at(t, 2)), garage(307), garage(322), at(100, 4), at(600, 4)], 'Saturday'), end = 295 + 1440;
    expect(buses.boarded(dirId, stop, last, 'overnight')?.last).toBe(end);
    expect(buses.later(dirId, stop, end, 'overnight')).toEqual({ towards: ['Garage'], last: 322 + 1440, next: 307 + 1440 });
    expect(buses.runsTo!(dirId, end, 'overnight')).toBe(322 + 1440);
    // The night after, from the next day's file, has none.
    expect(buses.later(dirId, stop, 1540, 'late')).toBeNull();
  });
  it('ends a list where the direction\'s last bus leaves, where each branch has its own line and none names an end (SEPTA 57 on Sunday night: not at one stop\'s 3:32 AM)', () => {
    const branched = cardDirectionsOf(rows.cta28, 'pmPeak'), ends = (runsTo?: number) => serviceEndsIn({ rows: rows.cta28 }, 'pmPeak', { boarded: (_d: unknown, at: string) => ({ last: 1000, stop: at }), leaving: () => null, leavingLine: () => null, later: () => null, say: () => '', ...(runsTo ? { runsTo: () => runsTo } : {}) } as never)?.end;
    expect(branched).toBeGreaterThan(1);
    expect(ends()?.[0]).toBe(1000);
    expect(ends(Infinity)?.[0]).not.toBe(1000);
  });
  it('gives a list the buses that leave later from other stops, in the route\'s own words (Muni\'s T on Saturday: to 11:36 PM, and trains until 12:49 AM)', async () => {
    const buses = await busesOf([['Far End', last - 30, last], ['Garage', last + 15, null]]), r = { rows: rows.cta6, key: '6', name: '6', shortName: '6', longName: null, mode: 'bus' } as unknown as RouteRows;
    const own = cardPeriodFor(r, 'late', undefined, id => id, buses), list = listFigure(r, 'late', buses).schedule!;
    expect(own.others).toMatch(/^\. Other buses on this route leave later from other stops, toward Garage/);
    expect(list.endsWith(own.others!)).toBe(true);
    expect(list.split('Other buses')).toHaveLength(2);
    expect(listFigure(r, 'late', { ...buses, later: () => null }).schedule ?? '').not.toContain('Other buses');
  });
  it('gives a list the last bus of a way that only has a few trips, once it leaves after the list\'s own end (Winnipeg 74, weekday late: to 11:26 PM, and a trip the other way at 12:01 AM)', () => {
    // CTA 21 on Sunday: every 20 min until 11:41 PM, and one trip the other way at 12:14 AM.
    const asked: unknown[] = [], far = { towards: ['Polo Park'], last: 1441 }, r = { rows: rows.cta21Sunday, key: '21', name: '21', shortName: '21', longName: null, mode: 'bus' } as unknown as RouteRows;
    const buses = (last: number) => ({ boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leaving: () => null, leavingLine: () => null, later: (d: unknown, at: unknown, after: number) => { if (at !== null || last <= after) return null; asked.push(Number(d)); return { ...far, last }; },
      say: (w: Array<{ towards: string[]; last: number }>) => MCP_ANSWER_NOTES.laterFromOtherStops('buses', w) }) as never;
    expect(tripWaysAfter(r, 'late', buses(1454), 1421)).toEqual([{ towards: ['Polo Park'], last: 1454 }]);
    expect(asked).toHaveLength(1);
    expect(listFigure(r, 'late', buses(1454)).schedule).toMatch(/to 11:41 PM\. Other buses on this route leave later from other stops, toward Polo Park; the last leaves at 12:14 AM\.$/);
    // Not one that leaves before the list's end, nor a way that has a wait (CTA 28 at midday).
    expect(listFigure(r, 'late', buses(1415)).schedule ?? '').not.toContain('Other buses');
    expect(tripWaysAfter({ rows: rows.cta28 }, 'midday', buses(880), 600)).toEqual([]);
    expect(MCP_ANSWER_NOTES.laterFromOtherStops('buses', [{ towards: ['Polo Park'], last: 1424 }, far])).toBe('Other buses on this route leave later from other stops, toward Polo Park; the last leaves at 12:01 AM.');
  });
  it('gives a list every end the route\'s own line gives, where each way has one wait (CTA 47, weekday late: until 12:59 AM one way and 1:50 the other)', () => {
    const one = /(?:^|: )Every [\d–]+ min from [^,]+ to (\d{1,2}(?::\d{2})? [AP]M)(?: on part of the route)?$/, told: string[] = [];
    for (const [name, own] of Object.entries(rows)) for (const period of ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'] as const) {
      const r = { rows: own, key: name, name, shortName: name, longName: null, mode: 'bus' } as unknown as RouteRows;
      const line = cardPeriodFor(r, period).schedule, ends = line?.split('; ').map(l => one.exec(l)?.[1]), list = listFigure(r, period);
      if (!ends?.length || !ends.every(e => e != null) || new Set(ends).size < 2 || !list.shown.startsWith('every ')) continue;
      told.push(`${name} ${period}`);
      const [first, last] = [ends[0]!, ends[1]!].map(e => e.replace(/ [AP]M$/, ''));
      expect(`${told.at(-1)}: ${list.schedule}`).toMatch(new RegExp(`until .*\\b${first}\\b`));
      expect(`${told.at(-1)}: ${list.schedule}`).toMatch(new RegExp(`until .*\\b${last}\\b`));
    }
    expect(told.length).toBeGreaterThan(0);
  });
  it('takes no hours from a line with another wait than the list\'s (TCAT 10 at midday: its own line has only the "Last Loop" buses, every 24 min to 11:48 AM, and every 12 runs on past 3 PM)', () => {
    const saved = JSON.parse(gunzipSync(readFileSync(join(import.meta.dirname, 'gate/data/tcat.json.gz'))).toString()) as { features: Array<{ properties: RouteRows['rows'][number] }> };
    const r = { rows: saved.features.map(f => f.properties).filter(p => p.routeShortName === '10' && p.day === 'Weekday'), key: '10', name: '10', shortName: '10', longName: null, mode: 'bus' } as unknown as RouteRows;
    expect(cardPeriodFor(r, 'midday').schedule).toBe('Every 24 min from 9 AM to 11:48 AM');
    expect(listFigure(r, 'midday').shown).toBe('every 12 min');
    expect(listFigure(r, 'midday').schedule ?? '').not.toContain('11:48');
  });
  it('follows a night the file writes as 0:xx: the Staten Island Ferry, 11:30 PM and then 12:00, 12:30 and 1 AM, does not end at 11:30', async () => {
    const at = async (starts: number[]) => {
      const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Start', stop, 'End'], routes: [['6', '6']], headsigns: ['X'], tripDirections: [...starts, 0].map(() => dirId),
        trips: [...starts.map(s => [0, 0, 1, [0, s - 5, s - 5, 1, s, s, 2, s + 9, s + 9]]), [0, 0, 1, [0, 1500, 1500, 1, last, last]]] as Timetable['trips'] };
      const { index, shards } = splitTimetable(t);
      data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
      return (await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', ['6'], 'buses'))!.boarded(dirId, stop, last);
    };
    expect(await at([1380, 1410, 6, 36, 60])).toMatchObject({ last: 1500 });
    expect(await at([1380, 1410, 6, 36, 60, 150, 240, 330, 390])).toMatchObject({ last: Infinity });
    expect(await at([1380, 1410])).toEqual({ last: 1410, stop });
    // A later bus at the stop than the rows' own last (GRTC 1A, 11:56 and 11:58 PM).
    expect(await at([1380, 1410, last + 2])).toMatchObject({ last: last + 2 });
  });
  it('nor counts one that calls here too, over 90 minutes after the last', async () => {
    expect(await lateLine([['Far End', last - 30, last], ['Garage', last + 80 - 1440, last + 100 - 1440]])).not.toContain('Other buses');
    expect(await lateLine([['Far End', last - 30, last], ['Garage', last + 80 - 1440, null]])).toContain('Other buses');
  });
  it('names no last bus from other stops where they run on past 6 AM (Bx24 read "the last leaves at 4:55 AM")', async () => {
    expect(await lateLine([['Far End', last - 30, last], ...[1, 2, 3, 4, 5].map(n => ['Garage', last + n * 60 - 1440, null] as [string, number, null])])).not.toContain('Other buses');
  });
  it('nor where the night\'s buses from other stops lead into morning ones from here (Bx24: 4:55 AM, then 5:36 from the stop itself)', async () => {
    const night = [1, 2, 3].map(n => ['Garage', last + n * 60 - 1440, null] as [string, number, null]);
    const morning = [4, 5].map(n => ['Far End', last + n * 60 - 1440, last + n * 60 - 1435] as [string, number, number]);
    expect(await lateLine([['Far End', last - 30, last], ...night])).toContain('the last leaves at 4:30 AM');
    expect(await lateLine([['Far End', last - 30, last], ...night, ...morning])).not.toContain('Other buses');
  });
  it('a trip that only lets people off at the stop is one of the later buses', async () => {
    expect(await lateLine([['Far End', last - 30, last], ['Garage', last + 5, last + 20, undefined, { dropOnly: true }]])).toMatch(/toward Garage; the last leaves at 1:35 AM\.$/);
  });
  it('reads a night written as two days through to its last bus: TTC 352 to Sunnybrook, 28:25 and then 4:44 and 4:55', async () => {
    const at = lastsOfDirections(rows.cta9)[0];
    const night = async (starts: number[]) => {
      const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Start', at.stop, 'End'], routes: [['9', '9']], headsigns: ['X'], tripDirections: starts.map(() => at.dirId),
        trips: starts.map(s => [0, 0, 1, [0, s - 5, s - 5, 1, s, s, 2, s + 9, s + 9]]) as Timetable['trips'] };
      const { index, shards } = splitTimetable(t);
      data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
      return (await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta9 }, 'Weekday', ['9'], 'buses'))!.boarded(at.dirId, at.stop, at.last);
    };
    expect(await night([1675, 1705, 284, 295, 700])).toMatchObject({ last: 295 + 1440, night: true });
    // On past 6 AM: no last bus. A morning that starts more than 90 minutes later is the next day's.
    expect(await night([1675, 1705, 284, 295, 345, 375])).toMatchObject({ last: Infinity });
    expect(await night([1600, 320, 375])).toMatchObject({ last: 1600 });
  });
  it('gives each way its own last where both have later buses (AC Transit 86)', () => {
    expect(MCP_ANSWER_NOTES.laterFromOtherStops('buses', [{ towards: ['Mack Street'], last: 1441 }, { towards: ['Hayward BART'], last: 1438 }])).toBe('Other buses on this route leave later from other stops: the last toward Mack Street at 12:01 AM, and the last toward Hayward BART at 11:58 PM.');
  });
  it('ends at the last bus people can board there, not where the last trip arrives (Calgary 9, 1:43 AM)', async () => {
    expect(await lateLine([['Far End', last - 60, last - 30], ['Short', last - 40, last, true]])).toContain('to 1 AM');
  });
  it('and so where the card\'s own words name that arrival (SeaBus: "every 30 min until 1:12 AM", its 1 AM sailing getting in)', async () => {
    const say = (value: string, end: number) => scheduleOf([{ dirId, direction: 'Southbound', lines: [{ label: 'X', value }] }] as never, rows.cta6, 'late', { boarded: () => ({ last: end, stop }), leaving: () => null, leavingLine: () => null, later: () => null, say: () => '' }).text;
    expect(say('every 30 min until 1:30 AM', last - 12)).toContain('to 1:18 AM');
    expect(say('every 30 min until 1:30 AM', last)).toContain('to 1:30 AM');
    // A slower end after its last bus has no buses, so it isn't said (Barrie 8A, Saturday evening); one with buses is.
    expect(say('every 30 min until 1:17 AM, then every 60 min', last - 12)).toMatch(/every 30 min from 11 PM (?:to|until) 1:18 AM$/i);
    expect(say('every 30 min until 12:17 AM, then every 60 min', last - 12)).toContain('then every 60 min to 1:18 AM');
    // Another time in the card's words is its own and stays.
    expect(say('every 30 min until 1:25 AM', last - 12)).toContain('1:25 AM');
  });
  it('ends at the last trip\'s own start where every trip ends at the stop (Loudoun County 351), or at the part of the day\'s end where its first stop isn\'t known', async () => {
    const said = await lateLine([['Short', last - 90, last - 50, true], ['Short', last - 40, last, true]]);
    expect(said).toMatch(/to (12:50|2) AM/);
    expect(said).not.toContain('1:30 AM');
  });
  it('there, counts each bus as it leaves the direction\'s first stop, not as its trip starts elsewhere (STM 777, 1:20 AM not 1:17)', async () => {
    const first = (rows.cta6.find(r => Number(r.directionId ?? 0) === dirId && r.stopOrder?.includes(stop))!.stopOrder as string[])[0];
    const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Depot', first, stop], routes: [['6', '6']], headsigns: ['X'], tripDirections: [dirId, dirId],
      trips: [[0, 0, 1, [1, last - 13, last - 13, 2, last - 4, last - 4]], [0, 0, 1, [0, last - 14, last - 14, 1, last - 10, last - 10, 2, last, last]]] as Timetable['trips'] };
    const { index, shards } = splitTimetable(t);
    data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
    expect((await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', ['6'], 'buses'))!.boarded(dirId, stop, last)).toEqual({ last: last - 10, stop: first });
  });
  describe('at a stop where nobody can board', () => {
    const order = rows.cta6.find(r => Number(r.directionId ?? 0) === dirId && r.stopOrder?.includes(stop))!.stopOrder as string[];
    /** Trips every `by` minutes that end at the row's stop, `ride` minutes after they leave the direction's `at`th stop. */
    const ending = async (ride: number, by: number, at = 0, before = false, more: { turnsBack?: number; edgeStop?: string; otherWay?: true } = {}) => {
      const starts = Array.from({ length: 9 }, (_, i) => last - ride - i * by);
      const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Depot', order[at], stop], routes: [['6', '6']], headsigns: ['X'], tripDirections: [...starts, 0].map(() => dirId),
        trips: [...starts.map(s => [0, 0, 1, [...(before ? [0, s - 9, s - 9] : []), 1, s, s, 2, s + ride, s + ride]]), ...(more.turnsBack ? [[0, 0, 1, [1, more.turnsBack, more.turnsBack, 0, more.turnsBack + 5, more.turnsBack + 5]]] : [])] as Timetable['trips'] };
      if (!more.turnsBack) t.tripDirections!.pop();
      if (more.otherWay) t.tripDirections![starts.length] = 1 - dirId;
      const read = more.edgeStop ? rows.cta6.map(row => (Number(row.directionId ?? 0) === dirId ? { ...row, rowPeriodEdgeStop: more.edgeStop } : row)) as RouteRows['rows'] : rows.cta6;
      const { index, shards } = splitTimetable(t);
      data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
      return (await lastBusesOf({ slug: 'x' } as never, { rows: read }, 'Weekday', ['6'], 'buses'))!;
    };
    it('knows when each trip leaves, from whichever of the direction\'s stops it starts at (STL 714 starts past the third)', async () => {
      for (const [at, before] of [[0, false], [5, false], [0, true]] as const) {
        const left = (await ending(12, 20, at, before)).leaving(dirId, stop);
        expect(left?.trips.length, `stop ${at}`).toBe(9);
        expect(left!.trips.every(t => t.there - t.leaves === 12 && t.from === order[at])).toBe(true);
      }
    });
    it('says nothing where people can board there', async () => {
      await lateLine([['Far End', last - 60, last - 30], ['Far End', last - 30, last]]);
      expect((await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', ['6'], 'buses'))!.leaving(dirId, stop)).toBeNull();
    });
    it('gives the line, the card line and the list one time, and names the stop they leave from (CIV-7718)', async () => {
      const buses = await ending(12, 20), { cardLines, schedule } = cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, id => id, buses);
      expect(schedule).toContain('to 1:18 AM');
      expect(schedule).not.toContain('1:30 AM');
      const r = { rows: rows.cta6, key: '6', name: '6', shortName: '6', longName: null, mode: 'bus' } as unknown as RouteRows;
      const was = listFigure(r, 'late'), now = listFigure(r, 'late', buses), text = (f: typeof now) => `${f.shown} ${f.schedule ?? ''}`;
      expect(text(was)).toContain('1:30 AM');
      expect(text(now)).not.toContain('1:30 AM');
      expect(cardLines.some(d => d.readAt === order[0])).toBe(true);
    });
    it('runs to a later bus that turns back before the stop (Eastern Sierra\'s Purple Line: 4:45 PM, then 5:15), and gives its trips where that wait doesn\'t fit', async () => {
      const say = async (turnsBack?: number) => cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, id => id, await ending(12, 20, 0, false, { turnsBack })).schedule;
      expect(await say()).toContain('to 1:18 AM');
      expect(await say(last + 8)).toContain('to 1:38 AM');
      expect(await say(last + 25)).toMatch(/\b8 trips from \d\d:\d\d PM to 1:55 AM/);
    });
    it('ends no line while buses still leave its first stop at its pace, though they turn back before the stop (Kamloops 3 on Saturday: 8:55 PM, then 9:55)', async () => {
      const buses = await ending(12, 20), say = (value: string, own = buses) => scheduleOf([{ dirId, direction: 'Southbound', lineStops: [[stop]], lines: [{ label: 'X', value }] }] as never, rows.cta6, 'late', own).text;
      expect(buses.goesOn!(dirId, order[0], last - 52, 20)).toBe(last - 12);
      expect(buses.goesOn!(dirId, order[0], last - 52, 19)).toBe(last - 52);
      expect(buses.goesOn!(dirId, 'elsewhere', last - 52, 20)).toBeNull();
      // One going on the same way counts; one going the other way doesn't.
      expect((await ending(12, 20, 0, false, { turnsBack: last + 8 })).goesOn!(dirId, order[0], last - 52, 20)).toBe(last + 8);
      expect((await ending(12, 20, 0, false, { turnsBack: last + 8, otherWay: true })).goesOn!(dirId, order[0], last - 52, 20)).toBe(last - 12);
      expect(say('every 20 min until 12:50 AM')).toContain('to 1:18 AM');
      expect(say('every 20 min until 12:50 AM', { ...buses, goesOn: () => last - 52 })).toContain('to 12:38 AM');
      expect(say('every 20 min until 12:50 AM', { ...buses, goesOn: () => 1570, boarded: (_d, at) => ({ last: Infinity, stop: at }) })).toContain('to 2 AM');
    });
    it('gives the trips where the first bus\'s own start isn\'t known, never "from 6 AM" (CTtransit 906 on weekdays: 6:23 AM)', () => {
      const lost = { trips: [{ there: 999, leaves: 990, from: 'x' }] }, base = { boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leavingLine: () => null, later: () => null, say: () => '' };
      const say = (leaving: typeof lost | null) => cardPeriodFor({ rows: rows.cta21Sunday }, 'amPeak', undefined, id => id, { ...base, leaving: () => leaving, trips: () => ({ value: '3 trips from 6:23 AM to 8:23 AM', stops: ['x'] }) }).schedule;
      expect(say(null)).toContain('from 6:12 AM');
      expect(say(lost)).toContain('3 trips from 6:23 AM to 8:23 AM');
      expect(say(lost)).not.toMatch(/from 6 AM|6:12/);
    });
    it('gives the trips and where they leave from where the wait doesn\'t fit when they leave, never the wait alone (Strategy, 2026-12-27; Staten Island\'s SIM26)', async () => {
      const buses = await ending(12, 20), off = { ...buses, leaving: (d: string | number) => (Number(d) === dirId ? { trips: Array.from({ length: 9 }, (_, i) => ({ there: last - i * 20, leaves: last - 12 - i * 3, from: order[0] })) } : null) };
      const said = cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, id => id, off); const line = said.cardLines.find(d => d.lines[0].value.includes('trips'))!;
      expect(line.lines[0]).toEqual({ label: line.lines[0].label, value: '7 trips from 11:18 PM to 1:18 AM' });
      expect((line as { readAt?: string }).readAt).toBe(order[0]);
      expect(said.schedule).toContain('7 trips from 11:18 PM to 1:18 AM');
      // The list says the same, each direction with its own line.
      expect(listWordsLeaving('every 20 min until 1:30 AM', { rows: rows.cta6 }, 'late', off).trips?.size).toBe(1);
      // Both stops where the first and last leave different ones, also one the route's rows don't name (LADOT 423: 6 AM from TOCTC Park & Ride).
      const from = (nameOf?: typeof off.nameOf) => cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, id => (id === order[0] ? 'Listed' : null), { ...off, nameOf, trips: () => ({ value: '2 trips from 11:18 PM to 1:18 AM', stops: ['depot', order[0]] }) }).cardLines.find(d => d.lines[0].value.includes('trips'))!.readAt;
      expect(from(id => (id === 'depot' ? 'Park & Ride' : null))).toBe('Park & Ride and Listed');
      const r = { rows: rows.cta6, key: '6', name: '6', shortName: '6', longName: null, mode: 'bus' } as unknown as RouteRows, listed = listFigure(r, 'late', off);
      expect(listed.shown).toContain('7 trips from 11:18 PM to 1:18 AM');
      expect(listed.schedule).toContain('7 trips from 11:18 PM to 1:18 AM');
      // A last that leaves after these hours end is no time of the list's: it runs to their end (CTA 151 on Sunday).
      expect(listWordsLeaving('every 20 min until 1:30 AM', { rows: rows.cta6 }, 'late', { ...buses, leaving: () => null, leavingLine: () => null, trips: () => null, boarded: (_d, at) => ({ last: 1573, stop: at }) }).shown).toBe('every 20 min until 2 AM');
      // Where the timetable doesn't say when they start, the line stays as it was.
      const silent = cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, id => id, { ...off, trips: () => null, boarded: (_d, at, l) => ({ last: l, stop: at }) });
      expect(silent.schedule).toBe(cardPeriodFor({ rows: rows.cta6 }, 'late').schedule);
    });
    it('gives the trips where the last is only an arrival and service ends (VIA 214: to 12:58 AM, not 2 AM)', async () => {
      const buses = await ending(12, 20);
      expect(cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, undefined, { ...buses, leaving: () => null, boarded: d => (Number(d) === dirId ? null : { last: 1464, stop: 'x' }), later: () => null, trips: () => ({ value: '2 trips from 11:58 PM to 12:58 AM', stops: [] }) }).schedule).toContain('2 trips from 11:58 PM to 12:58 AM');
    });
    it('a list keeps a time the route\'s own line gives, so the two never disagree (Valley Metro SR51: 5:49 PM)', () => {
      const none = { boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leaving: () => null, leavingLine: () => null, later: () => null, say: () => '' };
      const read = { rows: rows.cta21Sunday } as never, moved = { ...none, arrival: (t: number) => (Math.round(t) === 1421 ? 1400 : null) };
      expect(cardPeriodFor(read, 'late', undefined, undefined, none).schedule).toContain('11:41 PM');
      expect(listFigure(read, 'late', moved).shown).toBe('every 20 min until 11:41 PM');
    });
    it('says no trip starts then, and until when those already on their way run', async () => {
      const buses = await ending(12, 20), part = (start: number, end: number) => buses.trips!(dirId, null, { start, end })?.value;
      expect(part(last - 11, last + 60)).toBe('no trips start from 1:19 AM to 2:30 AM; buses already on their way run until 1:30 AM');
      expect(part(last + 5, last + 60)).toBe('no trips start from 1:35 AM to 2:30 AM');
      // The latest of two on their way; and one that starts just as the hours end is the next hours' own.
      const long = await ending(32, 20), at = (start: number, end: number) => long.trips!(dirId, null, { start, end })?.value;
      expect(at(last - 31, last + 60)).toBe('no trips start from 12:59 AM to 2:30 AM; buses already on their way run until 1:30 AM');
      expect(at(last - 72, last - 32)).toBe('2 trips from 12:18 AM to 12:38 AM');
      expect(part(last - 12, last + 60)).toBe('1 trip at 1:18 AM');
      expect(buses.trips!(dirId, [stop], { start: last - 40, end: last })).toEqual({ value: '2 trips from 12:58 AM to 1:18 AM', stops: [order[0], order[0]] });
      expect(buses.trips!(dirId, ['elsewhere'], { start: last - 40, end: last })).toBeNull();
    });
    it('counts trips alike in every stop and time once (CDTA 805: its 7:51 AM trip is listed twice), and takes no stop that only lets people off for a start (AVTA 787)', async () => {
      const read = async (trips: Timetable['trips'], noPickup: number[] = [], places = ['Depot', order[0], stop]) => {
        const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places, routes: [['6', '6']], headsigns: ['X', 'Y'], tripDirections: trips.map(() => dirId), noPickup, trips };
        const { index, shards } = splitTimetable(t);
        data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
        return (await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', ['6'], 'buses'))!;
      };
      const at = (s: number, end = s + 12) => [1, s, s, 2, end, end], count = async (trips: Timetable['trips'], noPickup?: number[], places?: string[]) => (await read(trips, noPickup, places)).trips!(dirId, null, { start: last - 60, end: last })?.value;
      expect(await count([[0, 0, 1, at(last - 40)], [0, 1, 1, at(last - 40)], [0, 0, 1, at(last - 12)]])).toBe('2 trips from 12:50 AM to 1:18 AM');
      // A minute apart at one stop, or on another day, it is a trip of its own.
      expect(await count([[0, 0, 1, at(last - 40)], [0, 0, 1, at(last - 40, last - 27)], [0, 0, 1, at(last - 12)]])).toBe('3 trips from 12:50 AM to 1:18 AM');
      expect(await count([[0, 0, 2, at(last - 40)], [0, 0, 1, at(last - 40)], [0, 0, 1, at(last - 12)]])).toBe('2 trips from 12:50 AM to 1:18 AM');
      // Nor is one with another time or stop on the way, or one people can't board on the way.
      const via = (mid: number, place = 1): number[] => [0, last - 40, last - 40, place, mid, mid, 2, last, last], two = '2 trips at 12:50 AM';
      expect(await count([[0, 0, 1, via(last - 30)], [0, 0, 1, via(last - 30)]])).toBe('1 trip at 12:50 AM');
      expect(await count([[0, 0, 1, via(last - 30)], [0, 0, 1, via(last - 31)]])).toBe(two);
      expect(await count([[0, 0, 1, via(last - 30)], [0, 0, 1, via(last - 30, 3)]], [], ['Depot', order[0], stop, 'Other'])).toBe(two);
      expect(await count([[0, 0, 1, via(last - 30)], [0, 0, 1, via(last - 30)]], [1, 1])).toBe(two);
      // Boards at the depot, which no row lists, then only lets people off, at the rows' first stop too.
      const far = await read([[0, 0, 1, [0, last - 80, last - 80, 1, last - 12, last - 12, 2, last, last]]], [0, 1]);
      expect(far.leaving(dirId, stop)?.trips).toEqual([]);
      expect(far.trips!(dirId, null, { start: last - 90, end: last })?.value).toBe('1 trip at 12:10 AM');
    });
    it('names any stop of the agency, a station by its own name or else one of its stops', async () => {
      const buses = await ending(12, 20), store = data.currentStore(), index = await store.timetableIndex!('x'), shards = await Promise.all(Array.from({ length: index!.shards }, (_, n) => store.timetableShard!('x', n))), t = (id: string, name: string, parent: string | null) => ({ id, name, parent, lat: 0, lon: 0, routeIds: ['6'] });
      expect(buses.nameOf!('nowhere')).toBeNull();
      data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n], stops: async () => [t('a', 'Bay A', 'P'), t('b', 'Bay B', 'Q'), t('Q', 'Q Station', null)] as never });
      const { nameOf } = (await lastBusesOf({ slug: 'named' } as never, { rows: rows.cta6 }, 'Weekday', ['6'], 'buses'))!;
      expect(['a', 'P', 'Q'].map(id => nameOf!(id))).toEqual(['Bay A', 'Bay A', 'Q Station']);
    });
    it('counts a trip from the first stop people can board it at', async () => {
      const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Depot', order[0], stop], routes: [['6', '6']], headsigns: ['X'], tripDirections: [dirId, dirId], noPickup: [0, 0],
        trips: [[0, 0, 1, [0, last - 30, last - 30, 1, last - 12, last - 12, 2, last, last]], [0, 0, 1, [1, last - 72, last - 72, 2, last - 60, last - 60]]] as Timetable['trips'] };
      const { index, shards } = splitTimetable(t);
      const read = async (own: typeof index) => { data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => own, timetableShard: async (_slug, n) => shards[n].places }); return (await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', ['6'], 'buses'))!.trips!(dirId, null, { start: last - 60, end: last }); };
      expect(await read(index)).toEqual({ value: '1 trip at 1:18 AM', stops: [order[0], order[0]] });
      // Files made before the first stops were saved don't say, so nothing is counted.
      expect(await read({ ...index, tripFrom: undefined, fromPlaces: undefined })).toBeNull();
    });
    it('for a list, knows an arrival also where people can board other trips at the stop (San Francisco Bay Ferry to Vallejo: 11:25 AM)', async () => {
      // One trip ends at the stop at `last`; another goes on from it 40 minutes before; one ends there from a place the rows don't list.
      const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Depot', order[0], stop], routes: [['6', '6']], headsigns: ['X'], tripDirections: [dirId, dirId, dirId, dirId, dirId],
        trips: [[0, 0, 1, [1, last - 12, last - 12, 2, last, last]], [0, 0, 1, [1, last - 52, last - 52, 2, last - 40, last - 40, 0, last - 30, last - 30]], [0, 0, 1, [0, last - 80, last - 80, 2, last - 70, last - 70]],
          // This one gets in as another can be boarded further back, so the time stays as the route's own line has it.
          [0, 0, 1, [1, last - 32, last - 32, 2, last - 20, last - 20]], [0, 0, 1, [0, last - 20, last - 20, 1, last - 15, last - 15]]] as Timetable['trips'] };
      const { index, shards } = splitTimetable(t);
      data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
      const of = async (forList: boolean) => (await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', [String(rows.cta6[0].routeId), '6'], 'buses', forList))!.arrival!;
      const arrival = await of(true);
      expect(arrival(last, dirId)).toBe(last - 12);
      expect(arrival(last)).toBe(last - 12);
      expect(arrival(last - 40, dirId)).toBeNull();
      expect(arrival(last - 70, dirId)).toBe('unknown');
      expect(arrival(last - 5, dirId)).toBeNull();
      expect(arrival(last - 20, dirId)).toBeNull();
      // The route's own answer keeps its own reading.
      expect((await of(false))(last, dirId)).toBeNull();
    });
    it('keeps a time that is a departure at another of the direction\'s reading stops (CTA 151: 12:14 AM on Lake Shore, an arrival at Union Station)', async () => {
      const buses = await ending(12, 20, 0, false, { edgeStop: order[0] });
      expect(buses.leavingLine(dirId, [stop], [last - 12])).toBeNull();
      expect(buses.leavingLine(dirId, [stop], [last])).toMatchObject({ trips: expect.any(Array) });
      expect(buses.leavingLine(dirId, [stop], [last - 7])).toBe('unknown');
    });
    it('moves each end of a list\'s range, and a time before a change of pace', async () => {
      const buses = await ending(12, 20), list = (shown: string) => listWordsLeaving(shown, { rows: rows.cta6 }, 'late', buses).shown;
      expect(list('Every 16 min from 11 PM until 1:12–1:30 AM')).toBe('Every 16 min from 11 PM until 1:12–1:18 AM');
      expect(list('every 16 min until 1:30 AM, then every 30 min')).toBe('every 16 min until 1:18 AM, then every 30 min');
      expect(list('3 trips from 11 PM–2 AM')).toBe('3 trips from 11 PM–2 AM');
    });
    it('moves a list\'s start, and leaves it out where that bus leaves before the part of the day (Huntsville 5: 6:55 AM is an arrival)', () => {
      const early = (ride: number) => ({ boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leaving: () => ({ trips: [{ there: 372, leaves: 372 - ride, from: 'A' }] }), leavingLine: () => null, later: () => null, say: () => '' });
      const list = (shown: string, ride: number) => listWordsLeaving(shown, { rows: rows.cta21Sunday }, 'amPeak', early(ride)).shown;
      expect(list('every 20 min from 6:12 AM', 20)).toBe('every 20 min');
      expect(list('every 20 min from 6:12 AM', 7)).toBe('every 20 min from 6:05 AM');
      expect(list('At 6:12 AM, then every 20 min from 6:50 AM', 7)).toBe('At 6:05 AM, then every 20 min from 6:50 AM');
    });
    it('a time no line names is still an arrival: given as when that bus leaves, or the list gives the trips (NJ Transit 551: 11:34 AM; Duluth 404: 7:25)', () => {
      const none = { boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leaving: () => null, leavingLine: () => null, later: () => null, say: () => '' };
      const list = (shown: string, arrival: (time: number) => number | 'unknown' | null, trips = true) => listWordsLeaving(shown, { rows: rows.cta21Sunday }, 'amPeak', { ...none, arrival, ...(trips ? { trips: () => ({ value: '3 trips from 7:24 AM to 8:24 AM', stops: [] }) } : {}) });
      const pace = 'every 31 min until 7:34 AM, then every 60 min';
      expect(list(pace, () => null)).toEqual({ shown: pace });
      expect(list(pace, t => (t === 454 ? 420 : null))).toEqual({ shown: 'every 31 min until 7 AM, then every 60 min' });
      // It leaves before the part of the day, or nothing says where it starts.
      expect(list('every 30 min from 6:25 AM', () => 350)).toEqual({ shown: 'every 30 min' });
      // A change of pace that falls before the part of the day once the bus has left: the route's own lines, never two waits with no time between (SIM3C).
      const change = listWordsLeaving('every 60 min, then every 19 min from 6:12 AM', { rows: rows.cta21Sunday }, 'amPeak', { ...none, leaving: () => ({ trips: [{ there: 372, leaves: 350, from: 'A' }] }) });
      expect(change.trips?.size).toBe(0);
      expect(list('every 30 min from 7:25 AM', () => 'unknown').trips?.size).toBeGreaterThan(0);
      expect(list('every 12 min until 7:50 AM, then every 60 min', () => 350).trips?.size).toBeGreaterThan(0);
      expect(list('every 30 min from 7:25 AM', () => 'unknown', false)).toEqual({ shown: 'every 30 min from 7:25 AM' });
    });
    it('leaves out a list\'s start where a bus already runs that way before it (TheBus 52: 6:55 AM, with buses since 4:30; made up from CTA 21)', () => {
      const same = { boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leaving: () => null, leavingLine: () => null, later: () => null, say: () => '' };
      const made = JSON.parse(JSON.stringify(rows.cta21Sunday), (_k, v) => (v?.span?.last != null && v.span.first == null ? { ...v, departuresByHour: { 5: 1, ...v.departuresByHour } } : v)) as RouteRows['rows'];
      expect(listWordsLeaving('every 20 min from 6:12 AM', { rows: made }, 'amPeak', same).shown).toBe('every 20 min');
      expect(listWordsLeaving('every 20 min from 6:12 AM', { rows: rows.cta21Sunday }, 'amPeak', same).shown).toBe('every 20 min from 6:12 AM');
    });
    it('gives the trips where the last bus left before the part of the day and only gets in during it (T3 Transit 23 on weekdays: "every 45 min from 7 PM to 6:26 PM"; made up from CTA 6)', () => {
      const ends = (last: number) => ({ boarded: (_d: unknown, at: string) => ({ last, stop: at }), leaving: () => null, leavingLine: () => null, later: () => null, trips: () => ({ value: '4 trips from 11:15 PM to 12:30 AM', stops: [] }), say: () => '' });
      const late = (last: number) => cardPeriodFor({ rows: rows.cta6 }, 'late', undefined, id => id, ends(last) as never).schedule;
      expect(late(1346)).toContain('4 trips from 11:15 PM to 12:30 AM');
      expect(late(1346)).not.toContain('10:26 PM');
      expect(late(1500)).toContain('to 1 AM');
      expect(listWordsLeaving('every 16 min until 1:30 AM', { rows: rows.cta6 }, 'late', ends(1346) as never).trips?.size).toBeGreaterThan(0);
    });
    it('judges a list by every way the route runs, also one the card has no line for (GO 21 on Saturday mornings, westbound) or whose line is read where none leaves then (CTA 206 on weekday mornings, eastbound)', async () => {
      const asked: unknown[] = [], buses = { leaveTimes: (d: unknown, stops: unknown) => { asked.push([Number(d), stops === null]); return Number(d) === 1 ? [440, 500] : [385, 450, 475, 480, 510, 535]; } };
      expect(busesEachWay({ rows: rows.go21Saturday }, 'amPeak', buses as never, new Set())).toEqual([{ at: [385, 450, 475, 480, 510, 535] }, { at: [440, 500] }]);
      expect(asked).toEqual([[0, false], [1, true]]);
      const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['Depot', stop, 'End'], routes: [['6', '6']], headsigns: ['X'], tripDirections: [dirId, dirId],
        trips: [[0, 0, 1, [0, 430, 430, 2, 470, 470]], [0, 0, 1, [0, last - 20, last - 20, 1, last, last, 2, last + 9, last + 9]]] as Timetable['trips'] };
      const { index, shards } = splitTimetable(t);
      data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), stops: async () => [], timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n].places });
      const read = (await lastBusesOf({ slug: 'x' } as never, { rows: rows.cta6 }, 'Weekday', [String(rows.cta6[0].routeId), '6'], 'buses', true))!;
      expect(read.leaveTimes!(dirId, [stop], { start: 360, end: 540 })).toEqual([430]);
    });
    it('keeps when its buses leave where its words lose a start the map still counts (QM24 on weekday afternoons: "from 4:03 PM" was a bus getting in; made up from CTA 21)', () => {
      const every = [360, 380, 400, 420, 440, 460, 480, 500, 520], buses = { boarded: (_d: unknown, at: string, l: number) => ({ last: l, stop: at }), leaving: () => null, leavingLine: () => null, later: () => null, leaveTimes: () => every, say: () => '' };
      const r = (from: RouteRows['rows']) => ({ rows: from, key: '21', name: '21', shortName: '21', longName: null, mode: 'bus' }) as unknown as RouteRows;
      const was = listFigure(r(rows.cta21Sunday), 'amPeak'), now = listFigure(r(rows.cta21Sunday), 'amPeak', { ...buses, leavingLine: (_d: unknown, _s: unknown, times: number[]) => (times.every(t => Math.abs(t - 422) < 1) ? { trips: [{ there: 422, leaves: 350, from: 'x' }] } : null) } as never);
      expect([was.shown, was.waitMinutes, was.leaves, now.shown]).toEqual(['every 20 min from 7:02 AM on part of the route', 62, undefined, 'every 20 min on part of the route']);
      expect(now.leaves?.[0].at).toEqual(every);
    });
  });
});
