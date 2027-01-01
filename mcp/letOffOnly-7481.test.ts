/** CIV-7481: at a stop where a route's buses only let people off (TTC's Kennedy Station drop-off platform), trip_time and combined_frequency counted them as leaving there. */
import { beforeEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { tripHandlers } from './tripTools';
import { transferHandlers } from './transferTools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';

const line = (route: string) => ({ geometry: { type: 'LineString', coordinates: [[-79.3, 43.7], [-79.2, 43.8]] as never }, properties: { routeId: route, routeShortName: route, routeLongName: `Route ${route}`, routeType: 3, day: 'Weekday', directionId: 0, headway: 30, headsign: 'Bay', headwayByPeriod: { amPeak: 30 } } });
const stop = (stopId: string, stopName: string, lon: number) => ({ geometry: { type: 'Point', coordinates: [lon, 43.7] as [number, number] }, properties: { stopId, stopName, routeIds: ['20', '943'] } });
const files = { fixture: [line('20'), line('943'), stop('DROP', 'Drop-off Platform', -79.3), stop('BAY', 'Bus Bay', -79.25)] };
const routeNames = async () => ['20', '943'].map((r): [string, string, string | null, string] => [r, r, `Route ${r}`, 'Bus']);
/** Both routes leave the garage, then call at the platform (visit 0 here) and the bay (visit 1), 8:00 to 8:55; `noPickup` names the visits where nobody can board, -1 being the garage. */
const after = (pairs: number[]) => pairs.map((x, i) => (i % 2 ? x + 1 : x));
const timetable = (noPickup: number[], noDropOff: number[] = []): Timetable => ({
  v: 1, referenceDate: '20261202', days: { Weekday: 'Wednesday', Saturday: null, Sunday: null }, places: ['DROP', 'BAY', 'GARAGE'], routes: [['20', '20'], ['943', '943']], headsigns: ['Bay'],
  trips: [480, 500, 520, 540].map((at, i) => [i % 2, 0, 1, [2, at - 5, at - 5, 0, at, at, 1, at + 5, at + 5], 1]), noPickup: after(noPickup), noDropOff: after(noDropOff),
} as never);
const use = (noPickup: number[], noDropOff: number[] = [], more: { features?: unknown[]; names?: typeof routeNames; old?: true } = {}) => {
  const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: (more.features ? { fixture: more.features } : files) as never, index: [] });
  const { index: whole, shards } = splitTimetable(timetable(noPickup, noDropOff));
  const { noDropOff: _off, ...before } = whole, index = more.old ? before : whole;
  data.useStore({ ...base, routeNames: more.names ?? routeNames, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
};
type Out = Record<string, unknown> & { routes: Array<{ route: string; trips: number }> };
const ask = async (tool: string, more = {}) => await tripHandlers[tool]({ agency: 'FX', from_stop: 'Drop-off Platform', to_stop: 'Bus Bay', ...more }) as Out;

beforeEach(() => use([]));
describe('a stop where buses only let people off', () => {
  it('counts every trip where all can be boarded', async () => {
    const a = await ask('trip_time');
    expect(a.routes.map(r => r.trips)).toEqual([2, 2]);
    expect(a.oneWayStopNote).toBeUndefined();
  });
  it('leaves out the route nobody can board, and names it apart', async () => {
    use([0, 0, 2, 0]); // both of route 20's trips
    for (const tool of ['trip_time', 'combined_frequency']) {
      const a = await ask(tool);
      expect(a.oneWayStopNote, tool).toMatch(/^On weekdays, buses on the 20 stop at Drop-off Platform only to let people off: nobody can board there\./);
      expect(a.answer, tool).toBeUndefined();
    }
    expect((await ask('trip_time')).routes.map(r => r.trips)).toEqual([2]);
  });
  it('says why where no trip is left, never that none goes', async () => {
    use([0, 0, 1, 0, 2, 0, 3, 0]);
    for (const tool of ['trip_time', 'combined_frequency']) {
      const a = await ask(tool);
      expect(a.answer, tool).toMatch(/^On weekdays, buses on the 20 and 943 stop at Drop-off Platform only to let people off/);
      expect(JSON.stringify(a), tool).not.toContain('No scheduled trip goes');
    }
  });
  it('says so where nobody can get off at the second stop', async () => {
    const all = [0, 1, 1, 1, 2, 1, 3, 1];
    for (const noPickup of [[], [0, 0, 1, 0, 2, 0, 3, 0]]) for (const tool of ['trip_time', 'combined_frequency']) {
      use(noPickup, all);
      const a = await ask(tool);
      expect(a.answer, tool).toMatch(/^On weekdays, buses on the 20 and 943 stop at Bus Bay only to pick people up: nobody can get off there\. Say that, never that the 20 and 943 don't go there or that there is no service\./);
      expect(JSON.stringify(a), tool).not.toContain('No scheduled trip goes');
    }
  });
  it('transfer_waits counts no arrival where nobody can get off, and says why', async () => {
    const at = async () => await transferHandlers.transfer_waits({ agency: 'FX', stop: 'Bus Bay', from_route: '20', to_route: '943' }) as Out;
    // Both routes end at the bay, so nothing leaves it: the words with every visit open are the ones it always had.
    expect((await at()).noWaits).toMatch(/^Atlas has no 943 trip that leaves/);
    use([], [0, 1, 2, 1]);
    expect((await at()).noWaits).toMatch(/^On weekdays, buses on the 20 stop at Bus Bay only to pick people up: nobody can get off there\./);
  });
  it('names only the stop those buses call at, not the one across the street where people can get off', async () => {
    const named = [stop('OUT', 'Union Station North', -79.25), stop('IN', 'Union Station South', -79.2501), stop('A', 'First', -79.3), stop('B', 'Last', -79.1)].map(s => ({ ...s, properties: { ...s.properties, routeIds: ['20'] } }));
    // Outbound from First only picks up at North; inbound from Last lets people off at South.
    const t = { ...timetable([]), places: ['OUT', 'IN', 'A', 'B'], trips: [[0, 0, 1, [2, 480, 480, 0, 490, 490, 3, 500, 500], 1], [0, 0, 1, [3, 480, 480, 1, 490, 490, 2, 500, 500], 1]], noDropOff: [0, 1] } as never as Timetable;
    const { index, shards } = splitTimetable(t);
    const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [line('20'), ...named] } as never, index: [] });
    data.useStore({ ...base, routeNames, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
    const a = await ask('trip_time', { from_stop: 'First', to_stop: 'Union Station' });
    expect(a.answer).toMatch(/stop at Union Station North only to pick people up/);
    expect(a.answer).not.toContain('Union Station South');
  });
  it('names only the bay those buses use, at a station whose bays are filed together', async () => {
    const named = [['DROP', 'Kennedy Station Drop-off'], ['BAY1', 'Kennedy Station Bay 1'], ['END', 'End of Line']].map(([id, name], i) => { const s = stop(id, name, -79.3 + i / 1000); return { ...s, properties: { ...s.properties, routeIds: ['20'] } }; });
    // Inbound trips let people off at the platform and carry on to the end; nothing leaves from it, and none of these uses Bay 1.
    const t = { ...timetable([]), places: ['K', 'END', 'S'], trips: [[0, 0, 1, [2, 470, 470, 0, 480, 480, 1, 500, 500], 1], [0, 0, 2, [2, 470, 470, 0, 480, 480, 1, 500, 500], 1]], noPickup: [0, 1], childStops: { DROP: [0, 1], BAY1: [1, 1] } } as never as Timetable;
    const { index, shards } = splitTimetable(t);
    const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [line('20'), ...named] } as never, index: [] });
    data.useStore({ ...base, routeNames, stops: async () => [['DROP', 'Kennedy Station Drop-off', 'K'], ['BAY1', 'Kennedy Station Bay 1', 'K'], ['END', 'End of Line', null]].map(([id, name, parent], i) => ({ id, name, parent, lat: 43.7, lon: -79.3 + i / 1000, routeIds: ['20'] })) as never, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
    const a = await ask('trip_time', { from_stop: 'Kennedy Station', to_stop: 'End of Line' });
    expect(a.answer).toMatch(/stop at Kennedy Station Drop-off only to let people off/);
    expect(a.answer).not.toContain('Bay 1');
  });
  it('never says a trip lets people off where it starts, with nobody aboard yet (TTC 71 at Mount Dennis Garage)', async () => {
    use([0, -1, 1, -1, 2, -1, 3, -1], [], { features: [...files.fixture, stop('GARAGE', 'Mount Dennis Garage', -79.4)] });
    const a = await ask('trip_time', { from_stop: 'Mount Dennis Garage' });
    expect(a.answer).toMatch(/^On weekdays, nobody can board buses on the 20 and 943 at Mount Dennis Garage\./);
    expect(JSON.stringify(a)).not.toMatch(/only to let people off|No scheduled trip goes/);
    expect((await ask('trip_time')).routes.map(r => r.trips)).toEqual([2, 2]);
  });
  it('names the hours asked about, and the day where none of those buses comes in them', async () => {
    use([0, 0, 1, 0, 2, 0, 3, 0]);
    for (const tool of ['trip_time', 'combined_frequency']) {
      expect((await ask(tool, { from_time: '8:00', to_time: '9:00' })).answer, tool).toMatch(/^From 8 AM to 9 AM, buses on the 20 and 943 stop at Drop-off Platform only to let people off/);
      expect((await ask(tool, { from_time: '15:00', to_time: '16:00' })).answer, tool).toMatch(/^On weekdays, buses on the 20 and 943 stop/);
    }
  });
  it('claims nothing about getting off where the timetable was built before it said', async () => {
    use([0, 0, 1, 0, 2, 0, 3, 0], [], { old: true });
    expect((await ask('trip_time')).answer).toMatch(/^On weekdays, nobody can board buses on the 20 and 943 at Drop-off Platform\. Say that, never that there is no service\./);
  });
  it('never says people can get off, or board, at a stop the bus passes with neither', async () => {
    use([0, 1, 1, 1, 2, 1, 3, 1], [0, 1, 1, 1, 2, 1, 3, 1]);
    const a = await ask('trip_time');
    expect(JSON.stringify(a)).not.toMatch(/only to (let people off|pick people up)/);
    const t = await transferHandlers.transfer_waits({ agency: 'FX', stop: 'Bus Bay', from_route: '20', to_route: '943' }) as Out;
    expect(String(t.noWaits)).not.toMatch(/only to/);
  });
  it('asked for one mode, says why its buses don\'t count, and never that none goes', async () => {
    const train943 = line('943');
    use([0, 0, 2, 0], [], { features: [line('20'), { ...train943, properties: { ...train943.properties, routeType: 1 } }, ...files.fixture.slice(2)], names: async () => [['20', '20', 'Route 20', 'Bus'], ['943', '943', 'Route 943', 'Subway/Metro']] });
    const bus = await ask('combined_frequency', { mode: 'bus' });
    expect(bus.answer).toMatch(/buses on the 20 stop at Drop-off Platform only to let people off/);
    expect(JSON.stringify(bus)).not.toContain('No route of that mode');
    const train = await ask('combined_frequency', { mode: 'subway' });
    expect(JSON.stringify(train)).not.toContain('only to let people off');
  });
  it('keeps the let-off answer when only the word match finds the stop', async () => {
    // "Main Platform North" is a stop none of these trips calls at; every word asked is also in the one they do.
    use([0, 0, 1, 0, 2, 0, 3, 0], [], { features: [line('20'), line('943'), stop('NONE', 'Main Platform North', -79.35), stop('DROP', 'Main Street Platform', -79.3), stop('BAY', 'Bus Bay', -79.25)] });
    const a = await ask('trip_time', { from_stop: 'Main Platform' });
    expect(a.answer).toMatch(/only to let people off/);
  });
  describe('another stop with the same words, where people can board', () => {
    // Every trip starts at the garage, about 40 m away, where people can board; nobody can at the platform. Further off, the word match would leave it out.
    const two = (platform: string) => use([0, 0, 1, 0, 2, 0, 3, 0], [], { features: [line('20'), line('943'), stop('DROP', platform, -79.3), stop('BAY', 'Bus Bay', -79.25), stop('GARAGE', 'Rd Avon Garage', -79.3005)] });
    it('never answers for the stop named with the other one\'s trips (SEPTA D2 at Avon Rd)', async () => {
      two('Avon Rd');
      for (const tool of ['trip_time', 'combined_frequency']) for (const routes of [undefined, ['20']]) {
        const a = await ask(tool, { from_stop: 'Avon Rd', ...(routes ? { routes } : {}) });
        expect(a.routes, tool).toEqual([]);
        expect(a.answer, tool).toMatch(/stop at Avon Rd only to let people off/);
      }
    });
    it('still finds the trips where the name asked is no stop\'s own', async () => {
      two('Avon Rd Platform');
      for (const from_stop of ['Avon Rd', 'Garage Avon Rd']) expect((await ask('trip_time', { from_stop })).routes.map(r => r.trips), from_stop).toEqual([2, 2]);
    });
  });
  it('uses the route\'s own word for its vehicles', () => expect(MCP_ANSWER_NOTES.letOffOnly(['Line 1'], 'trains', ['Union'], 'Sunday')).toMatch(/^On Sundays, trains on Line 1 stop at Union only/));
});
