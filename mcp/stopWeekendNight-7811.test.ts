/** CIV-7811: stop_frequency itself reads a weekend night from the right days' files. A Saturday's buses after midnight are in Sunday's file; the early ones in Saturday's own are Friday night's. */
import { expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';

const LATE = 'Late (11 PM–2 AM)';
vi.mock('./atlasData', async original => ({
  ...(await original<object>()),
  stopFrequency: async () => ({ matched: 'Alpha St', routes: [{ route: '29', destinations: [{ towards: 'Beta', direction: 0, periods: { [LATE]: 'Every 20 min from 11 PM to 2 AM' } }], allDestinations: { [LATE]: 'Every 20 min from 11 PM to 2 AM' } }], routeIdsRead: null, stopIdsRead: ['A1'], noNumber: [] }),
}));
const data = await import('./atlasData'), { handlers } = await import('./tools');

const [WEEKDAY, SATURDAY, SUNDAY] = [1, 2, 4];
/** Every 20 min from 6 AM to 11:40 PM each day, after the night before's: to 12:20 AM on Friday night, 1:00 on Saturday night and 1:40 on Sunday night. */
const NIGHTS = [[SATURDAY, 20], [SUNDAY, 60], [WEEKDAY, 100]] as const;
const trip = (days: number, at: number) => [0, 0, days, [0, at, at, 1, at + 10, at + 10]] as Timetable['trips'][number];
const every20 = (from: number, to: number) => Array.from({ length: (to - from) / 20 + 1 }, (_, i) => from + i * 20);
const trips = [...every20(360, 1420).map(at => trip(WEEKDAY | SATURDAY | SUNDAY, at)), ...NIGHTS.flatMap(([days, last]) => every20(0, last).map(at => trip(days, at)))];

async function lateOn(day: string, failing?: number, run = trips) {
  const { index, shards } = splitTimetable({ v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: '20261205', Sunday: '20261206' }, places: ['A1', 'B1'], routes: [['29', '29']], headsigns: ['Beta'], tripDirections: run.map(() => 0), trips: run });
  let reads = 0;
  data.useStore({
    ...memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20991231', center: [43.7, -79.4] }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] } }),
    stops: async () => [{ id: 'A1', name: 'Alpha St', lat: 43.71, lon: -79.41, routeIds: ['29'] }, { id: 'B1', name: 'Beta St', lat: 43.72, lon: -79.41, routeIds: ['29'] }],
    timetableIndex: async () => index, timetableShard: async (_: string, n: number) => { if (++reads === failing) throw new Error('not read'); return shards[n].places; },
  } as never);
  const r = (await handlers.stop_frequency({ agency: 'FX', stop_id: 'A1', day })) as { routes: Array<{ destinations: Array<{ periods: Record<string, string> }>; allDestinations: Record<string, string> }> };
  return { all: r.routes[0].allDestinations[LATE], words: r.routes[0].destinations[0].periods[LATE], reads };
}

it('ends each night at its own last bus', async () => {
  expect((await lateOn('Saturday')).words).toBe('Every 20 min from 11 PM to 1 AM');
  expect((await lateOn('Sunday')).words).toBe('Every 20 min from 11 PM to 1:40 AM');
  expect((await lateOn('Saturday')).all).toBe('Every 20 min from 11 PM to 1 AM');
});

it('keeps the words where the next day\'s file can\'t be read', async () => {
  const { reads } = await lateOn('Saturday');
  expect((await lateOn('Saturday', reads)).words).toBe('Every 20 min from 11 PM to 2 AM');
});

it('takes Saturday night\'s buses off Sunday\'s own file, on a route with none on weekdays', async () => {
  const weekend = [...every20(360, 1420).map(at => trip(SATURDAY | SUNDAY, at)), ...every20(0, 60).map(at => trip(SUNDAY, at))];
  expect((await lateOn('Saturday', undefined, weekend)).words).toBe('Every 20 min from 11 PM to 1 AM');
  expect((await lateOn('Sunday', undefined, weekend)).words).toBe('Every 20 min from 11 PM to 11:40 PM');
});
