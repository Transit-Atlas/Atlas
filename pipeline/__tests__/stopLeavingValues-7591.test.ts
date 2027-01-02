import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { dropShortTurnStopsOthersServe } from '../absorbedStopValues.js';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { takePooledStopValues } from '../stopRowPass.js';
import { attachStopEdges } from '../../shared/stopEdges';
import { buildStopRoutes, stopRowHeadway, stopRowRangeLow } from '../../shared/stopRoutes';
import { keepTodaysNumbers } from '../../shared/stopLeavingRows';
import type { StopBranch } from '../../shared/stopRowFigures';
import { stopRowWords } from '../../shared/stopRowText';
import type { TimePeriod } from '../../shared/cardTypes';

// CIV-7591: a stop card line counts only the buses people can board there and ride on. From a feed to the card.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-03T17:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

const STOPS = ['start', 'mid', 'here', 'far'];
/** One route's buses by the time they are at "here": `on` go on to "far", `end` finish there, `closed` go on only to a stop closed to riders,
 * `setDown` finish there and are marked set-down only,
 * `fromHere` start there under a sign of their own, closed to riders until a set-down last stop, `noBoarding` the same but the last stop takes riders,
 * `loop` leave "here" for "far" and come back to end there half an hour later, listed in the file by that return first,
 * `nextBay` pull ahead to the next bay of the station "here" is then in, and end there,
 * `branch` turn off after "mid" and finish at "side", `branchOn` go on from there to "end". */
interface Route { id: string; on: string[]; end?: string[]; closed?: string[]; setDown?: string[]; fromHere?: string[]; noBoarding?: string[]; branch?: string[]; branchOn?: string[]; loop?: string[]; nextBay?: string[] }

async function features(routes: Route[], lastSetsDown = false) {
  const zip = new JSZip();
  const file = (name: string, rows: string[]) => zip.file(`${name}.txt`, rows.join('\n'));
  const min = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
  file('agency', ['agency_id,agency_name,agency_url,agency_timezone', 'x,Example,https://example.com,America/Toronto']);
  file('routes', ['route_id,agency_id,route_short_name,route_long_name,route_type', ...routes.map(r => `${r.id},x,${r.id},Main,3`)]);
  file('calendar', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', 'all,1,1,1,1,1,1,1,20270101,20271231']);
  const hub = routes.some(r => r.nextBay);
  file('stops', [`stop_id,stop_name,stop_lat,stop_lon${hub ? ',location_type,parent_station' : ''}`, ...[...(hub ? ['hub,Hub,46.80,-71.2801'] : []), 'start,Start,46.80,-71.20', 'mid,Mid,46.80,-71.24', 'here,Here,46.80,-71.28', 'far,Far,46.80,-71.34', 'side,Side,46.82,-71.25', 'end,End,46.83,-71.25', 'shut,Layover,46.80,-71.29', ...(hub ? ['bay2,Here,46.80,-71.2803'] : [])]
    .map(row => hub ? `${row},${row.startsWith('hub') ? '1,' : /^(here|bay2),/.test(row) ? '0,hub' : '0,'}` : row)]);
  file('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...routes.flatMap(({ id }) => [
    ...[-71.20, -71.24, -71.28, -71.34].map((lon, i) => `${id}-long,46.80,${lon},${i + 1}`), ...[-71.20, -71.24, -71.28].map((lon, i) => `${id}-short,46.80,${lon},${i + 1}`), ...[-71.28, -71.34].map((lon, i) => `${id}-last,46.80,${lon},${i + 1}`),
    ...['branch', 'branchOn'].flatMap(kind => [[46.80, -71.20], [46.80, -71.24], [46.82, -71.25], ...(kind === 'branchOn' ? [[46.83, -71.25]] : [])].map(([lat, lon], i) => `${id}-${kind},${lat},${lon},${i + 1}`))])]);
  const trips: string[] = [], times: string[] = [];
  for (const r of routes) {
    for (const [kind, list] of [['on', r.on], ['end', r.end ?? []], ['closed', r.closed ?? []], ['setDown', r.setDown ?? []], ['fromHere', r.fromHere ?? []], ['noBoarding', r.noBoarding ?? []], ['branch', r.branch ?? []], ['branchOn', r.branchOn ?? []], ['loop', r.loop ?? []], ['nextBay', r.nextBay ?? []]] as const) list.forEach((t, i) => {
      const id = `${r.id}-${kind}-${i}`, at = min(t);
      trips.push(`${r.id},all,${id},0,${kind === 'fromHere' || kind === 'noBoarding' ? 'Far Mall' : 'Far'},${r.id}-${kind === 'on' ? 'long' : kind === 'fromHere' || kind === 'noBoarding' || kind === 'loop' ? 'last' : kind.startsWith('branch') ? kind : 'short'}`);
      if (kind === 'fromHere' || kind === 'noBoarding') {
        times.push(`${id},${clock(at)},${clock(at)},here,1,${kind === 'fromHere' ? '1,1' : '1,0'}`, `${id},${clock(at + 5)},${clock(at + 5)},far,2,${kind === 'fromHere' ? '1,0' : '0,0'}`);
        return;
      }
      if (kind === 'loop') {
        times.push(...[[30, 'here', 3], [0, 'here', 1], [15, 'far', 2]].map(([after, stop, seq]) => `${id},${clock(at + Number(after))},${clock(at + Number(after))},${stop},${seq},0,0`));
        return;
      }
      const calls = kind === 'on' ? STOPS : kind === 'branch' ? ['start', 'mid', 'side'] : kind === 'branchOn' ? ['start', 'mid', 'side', 'end'] : kind === 'closed' ? [...STOPS.slice(0, 3), 'shut'] : kind === 'nextBay' ? [...STOPS.slice(0, 3), 'bay2'] : STOPS.slice(0, 3);
      calls.forEach((stop, k) => times.push(`${id},${clock(at + (k - 2) * 5)},${clock(at + (k - 2) * 5)},${stop},${k + 1},${stop === 'shut' ? '1,1' : (kind === 'setDown' && stop === 'here') || (lastSetsDown && k === calls.length - 1) ? '1,0' : '0,0'}`));
    });
  }
  file('trips', ['route_id,service_id,trip_id,direction_id,trip_headsign,shape_id', ...trips]);
  file('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type', ...times]);
  const out = await processAgencyFeeds(await zip.generateAsync({ type: 'nodebuffer' }), [], { slug: 'example' } as never);
  return { features: JSON.parse(out.geojson as string).features as GeoJSON.Feature[], edges: JSON.parse(out.stopEdgesJson!) };
}

/** What each of the route's lines says at a stop. */
function lines(data: Awaited<ReturnType<typeof features>>, id: string, stop: string, period: TimePeriod) {
  const routes = buildStopRoutes({
    siblingIdsByAgency: { example: new Set([stop]) }, routesByAgency: { example: new Set([id]) },
    layers: { example: { type: 'FeatureCollection', features: attachStopEdges(data.features as never, data.edges, [stop]) } as unknown as GeoJSON.FeatureCollection },
    day: 'Weekday', period, branchReadings: true,
  });
  return routes.flatMap(r => r.branches.map(b => {
    const hw = stopRowHeadway(b, period), low = stopRowRangeLow(b, period);
    return (stopRowWords({ hw, periodText: b.periodText, tripsText: b.tripsText }, period).label ?? `every ${low != null ? `${low}–` : ''}${hw}`).replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
  }));
}

describe('a stop where some of a line\'s buses end (CIV-7591)', () => {
  // Québec City 80 to the airport at Les Saules, Sunday 7-11 PM: 8 buses come and 5 leave.
  const QUEBEC_80: Route = { id: '80', on: ['19:22', '19:52', '20:52', '21:52', '22:52'], end: ['19:37', '20:22', '21:22'] };
  // Brampton 50 to Gore Road North at Gore Meadows, weekday 6-9 AM: the buses between these end there.
  const MIDDAY = ['10:10', '10:40', '11:10', '11:40', '12:10', '12:40', '13:10', '13:40', '14:10', '14:40'];
  const BRAMPTON_50: Route = { id: '50', on: [...MIDDAY, '6:17', '6:46', '7:15', '7:44', '8:21', '8:46'], end: ['6:07', '6:24', '6:39', '6:56', '7:13', '7:28', '7:43', '7:57', '8:10', '8:25', '8:39', '8:55'] };

  it('gives the wait between the buses that leave', async () => {
    const data = await features([QUEBEC_80, BRAMPTON_50]);
    expect(lines(data, '80', 'here', 'evening')).toEqual(['every 60']);
    expect(lines(data, '50', 'here', 'amPeak')).toEqual(['every 29']);
    // The stop before still has all of them.
    expect(lines(data, '80', 'mid', 'evening')[0]).toMatch(/^every 30/);
    expect(lines(data, '50', 'mid', 'amPeak')[0]).toMatch(/^every 1[0-5]/);
  });

  it('leaves the figures the map and the route card read as they were', async () => {
    const [one] = (await features([QUEBEC_80])).features.map(f => f.properties as Record<string, any>).filter(p => p.day === 'Weekday' && p.stopLeavingValues?.here);
    expect(one.stopOwnDepartures.here.evening).toBe(8);
    expect(one.stopLeavingValues.here.trips.evening).toBe(5);
    expect(one.stopLeavingValues.here.edges.evening).toEqual([19 * 60 + 22, 22 * 60 + 52, 5]);
    expect(one.stopLeavingValues.mid).toBeUndefined();
  });

  it('gives the trips and their hours where too few leave for a wait, and none where none do', async () => {
    const data = await features([
      { id: '84', on: ['7:10', '8:20', ...MIDDAY], end: ['6:10', '6:40', '7:40', '8:45'] },
      { id: '82', on: MIDDAY, end: ['6:10', '6:40', '7:10', '7:40', '8:10', '8:40'] },
    ]);
    expect(lines(data, '84', 'here', 'amPeak')).toEqual(['2 trips from 7–9 AM']);
    expect(lines(data, '82', 'here', 'amPeak')).toEqual([]);
    expect(lines(data, '82', 'mid', 'amPeak')).toEqual(['every 30']);
    expect(lines(data, '82', 'here', 'midday').length).toBe(1);
  });

  it('gives the trips where the ones that leave come too unevenly for a wait', async () => {
    const data = await features([{ id: '7', on: [...MIDDAY, '6:05', '6:15', '6:25', '8:50'], end: ['6:35', '6:45', '6:55', '7:05', '7:15', '7:25', '7:35', '7:45', '7:55', '8:05', '8:15', '8:25', '8:35'] }]);
    expect(lines(data, '7', 'here', 'amPeak')).toEqual(['4 trips from 6–9 AM']);
  });

  it('counts a bus that goes on only to a stop closed to riders as one that ends', async () => {
    const data = await features([{ ...QUEBEC_80, end: [], closed: QUEBEC_80.end }]);
    expect(lines(data, '80', 'here', 'evening')).toEqual(['every 60']);
  });

  // VTA 70 at Milpitas BART: every bus at the first bay only pulls ahead to the next one, and the bay kept "every 34" where the station gave no line.
  it('counts a bus that only pulls ahead to the next bay of the station as one that ends, at the bay as at the station', async () => {
    const some = await features([{ ...QUEBEC_80, end: [], nextBay: QUEBEC_80.end }]);
    expect(lines(some, '80', 'here', 'evening')).toEqual(['every 60']);
    const none = await features([{ id: '70', on: [], nextBay: [...MIDDAY, ...QUEBEC_80.on] }]);
    for (const stop of ['here', 'hub']) expect(lines(none, '70', stop, 'evening')).toEqual([]);
    expect(lines(none, '70', 'mid', 'evening')).toEqual(['every 60']);
  });

  it('counts a bus that ends there and is marked set-down only the same way', async () => {
    const data = await features([{ ...QUEBEC_80, on: [...MIDDAY, ...QUEBEC_80.on], end: [], setDown: QUEBEC_80.end }]);
    expect(lines(data, '80', 'here', 'evening')).toEqual(['every 60']);
  });

  // Québec City marks every trip's last stop that way, so no trip in its data counts as one that ends anywhere.
  it('counts them the same way where every last stop is marked so', async () => {
    const data = await features([QUEBEC_80, BRAMPTON_50], true);
    expect(lines(data, '80', 'here', 'evening')).toEqual(['every 60']);
    expect(lines(data, '50', 'here', 'amPeak')).toEqual(['every 29']);
    expect(lines(data, '80', 'mid', 'evening')[0]).toMatch(/^every 30/);
  });

  // London 13 to White Oaks Mall at WELLBRA2 and Lévis L3 to Ste-Foy centre at 20575, weekday 6-9 AM.
  it.each(['fromHere', 'noBoarding'] as const)('gives no line to buses nobody can board where they start (%s)', async kind => {
    const data = await features([{ id: '13', on: [...MIDDAY, '6:25', '7:02', '7:32', '7:57', '8:27', '8:57'], [kind]: ['6:16', '6:31', '6:46', '7:01'] }]);
    expect(lines(data, '13', 'here', 'amPeak').length).toBe(1);
  });

  // Winnipeg F6 to South St. Vital at 50827: the row is drawn on its longer path, and the stop is the last one of a branch it takes in.
  it('gives no line at the end of a branch where every bus ends, and the ones that leave where some do', async () => {
    const own = (id: string, extra: Partial<Route> = {}): Route => ({ id, on: [...MIDDAY, '6:10', '6:40', '7:10', '7:40', '8:10', '8:40'], ...extra });
    const branch = ['10:20', '10:50', '11:20', '6:20', '6:50', '7:20', '7:50', '8:20', '8:50'];
    const data = await features([own('6', { branch })]);
    const row = data.features.map(f => f.properties as Record<string, any>).find(p => p.day === 'Weekday' && p.stopHeadways?.side)!;
    expect(row.stopOrder).not.toContain('side');
    expect(lines(data, '6', 'side', 'amPeak')).toEqual([]);
    expect(lines(data, '6', 'side', 'midday')).toEqual([]);
    const some = await features([own('6', { branch, branchOn: ['6:35', '7:35', '8:35'] })]);
    expect(lines(some, '6', 'side', 'amPeak')).toEqual(['every 60']);
    // The count is only for the parts of the day when some end there: no other line at the stop reads differently.
    const both = await features([own('6', { branch: ['6:20', '6:50', '7:20'], branchOn: ['6:35', '7:35', '8:35', '10:35', '11:35', '12:35'] })]);
    expect(both.features.map(f => f.properties?.stopLeavingValues?.side?.trips).filter(Boolean)[0]).toEqual({ amPeak: 3 });
    // Dutchess 35 Westbound at 174, weekday midday: one bus leaves and none ends, and its line went.
    const unread = { ...both, features: both.features.map(f => ({ ...f, properties: { ...f.properties, stopLeavingValues: undefined } })) };
    expect(lines(both, '6', 'side', 'midday')).toHaveLength(1);
    expect(lines(both, '6', 'side', 'midday')).toEqual(lines(unread, '6', 'side', 'midday'));
  });

  // CTtransit 82/84 to Buckland Hills/Rockville at 7579, weekday 7-11 PM: 4 buses that evening, all ending there, on a row read twice.
  it('keeps where buses only arrive with the pooled stop values a row takes', () => {
    const own = { stopHeadways: { a: 60 }, arriveOnlyStops: ['a'], stopLeavingValues: { a: {} }, tripCount: 4 };
    takePooledStopValues(own, { stopHeadways: { a: 56, last: 56 }, arriveOnlyStops: ['last'], tripCount: 12 });
    expect(own).toEqual({ stopHeadways: { a: 56, last: 56 }, arriveOnlyStops: ['a', 'last'], tripCount: 4 });
  });

  it('goes with the other figures where a short trip\'s stop is left to another row', () => {
    const row = (extra: object) => ({ type: 'Feature', geometry: null, properties: { routeId: '6', day: 'Weekday', stopHeadways: { side: 30 }, ...extra } }) as never;
    const short = row({ stopLeavingValues: { side: { all: 60, trips: {} } } }) as { properties: Record<string, object> };
    dropShortTurnStopsOthersServe([short as never, row({})], new Map([[short as never, new Set(['side'])]]));
    expect(short.properties.stopHeadways).toEqual({});
    expect(short.properties.stopLeavingValues).toEqual({});
  });

  // AC Transit 1T to San Leandro BART at San Leandro BART, weekday 2-6 AM: 8 buses, all ending there.
  it('gives no overnight trips at a line\'s last stop', async () => {
    const data = await features([{ id: '1', on: [...MIDDAY, '26:10', '26:40', '27:10', '28:10'] }], true);
    // Read as today, the row's own four trips give it a line.
    for (const f of data.features) if (f.properties!.directionFilterHeadwayByPeriod) f.properties!.directionFilterHeadwayByPeriod.overnight = 30;
    expect(lines({ ...data, features: data.features.map(f => ({ ...f, properties: { ...f.properties, stopLeavingValues: undefined } })) }, '1', 'far', 'overnight')).toEqual(['4 trips from 2–5 AM']);
    expect(lines(data, '1', 'far', 'overnight')).toEqual([]);
  });

  // CTtransit 16200 to New Haven at 8558, weekday 6-9 AM: with the 6:54 that ends there gone, no bus leaves before 7:42.
  // Its wait is then 35, more often than the 40 every bus gives, so it keeps the 40.
  it('says when the buses that leave start', async () => {
    const data = await features([{ id: '201', on: ['7:42', '8:22', '8:52', '9:22', '10:04'], end: ['6:54', '11:04', '12:04', '13:04', '14:04', '15:04', '16:07', '17:07', '18:22'] }]);
    expect(lines(data, '201', 'here', 'amPeak')).toEqual(['every 40 min from 7:42 AM']);
    // Its 7:42 is a trip the data also files apart (stopLoneDepartures); its own times hold it, so the words stay. An earlier one they don't hold ends them.
    const lone = (at: number, inOwn: object) => ({ ...data, features: data.features.map(f => ({ ...f, properties: { ...f.properties, stopLoneDepartures: { here: [at] }, stopLoneInOwn: inOwn } })) });
    expect(lines(lone(462, { here: [462] }), '201', 'here', 'amPeak')).toEqual(['every 40 min from 7:42 AM']);
    expect(lines(lone(400, {}), '201', 'here', 'amPeak').join()).not.toContain('7:42');
  });

  // CTtransit 16488 to Rose Hill at 2576, weekday 6-9 AM: four buses end there and one, filed apart, goes on at 8:20.
  it('gives the trips of the one bus that leaves the last stop of a line, not the wait between those that end', async () => {
    const data = await features([{ id: '47', on: [], end: ['6:25', '6:50', '7:20', '7:40'], branchOn: ['6:35', '7:05', '7:35', '8:05', '8:35'] }]);
    const props = data.features.map(f => f.properties!).filter(p => p.arriveOnlyStops?.includes('here'));
    expect(props.length).toBeGreaterThan(0);
    // The branch's reading (pieceReadings) is the wait between the buses that end there.
    const pieceReadings = { pieces: [{ kind: 'branch', index: 0, stopCount: 1, refStop: 'here', periods: { amPeak: { t: 'reading', v: 25 } }, stops: ['here'] }] };
    for (const p of props) Object.assign(p, { stopLoneDepartures: { here: [500] }, pieceReadings });
    expect(lines(data, '47', 'here', 'amPeak')).toEqual(['1 trip from 8–9 AM']);
  });

  // CTtransit 16203 to Foxon Rd at 4416, Saturday 3-7 PM: its five buses all go on, and buses under another sign end there.
  it('keeps a line\'s own words where only other rows\u2019 buses end there', async () => {
    const data = await features([{ id: '16', on: [...MIDDAY, '15:21', '15:57', '16:33', '17:09'] }]);
    const before = lines(data, '16', 'here', 'pmPeak');
    for (const f of data.features) if (f.properties?.stopOwnDepartures?.here) {
      const own = f.properties.stopOwnPeriodHeadways.here;
      f.properties.stopLeavingValues = { here: { all: 30, periods: { pmPeak: own.pmPeak }, lows: { pmPeak: 22 }, trips: f.properties.stopOwnDepartures.here, own } };
    }
    // With the live site's switches on (CIV-7534) it has its end time too, before these values as after: "until 5:09 PM", its last bus.
    expect(before).toEqual([expect.stringMatching(/^every 36( min until 5:09 PM)?$/)]);
    expect(lines(data, '16', 'here', 'pmPeak')).toEqual(before);
  });

  it('gives the start or end of the buses that leave, never of those that end', async () => {
    const data = await features([{ id: '9', on: [...MIDDAY, '19:10', '19:40', '20:10', '20:40'], end: ['19:25', '19:55', '20:25', '20:55', '21:25', '21:55', '22:25', '22:55'] }]);
    expect(lines(data, '9', 'here', 'evening')).toEqual(['every 30 min until 8:40 PM']);
  });

  it('never gives the whole line\'s wait and end time where only a few leave', async () => {
    const data = await features([{ id: '6', on: [...MIDDAY, '19:12', '20:22'], end: ['19:02', '19:22', '19:32', '19:42', '19:52', '20:02', '20:12', '20:32', '20:42', '20:52'] }]);
    expect(lines(data, '6', 'mid', 'evening')[0]).toMatch(/^every 10 min until/);
    expect(lines(data, '6', 'here', 'evening')).toEqual(['2 trips from 7–9 PM']);
  });

  // Burlington 3750 to Burloak at 996, 11 PM-2 AM: the 11:17 PM and 12:17 AM go on and the 1:17 AM, under a sign of its own, ends there: too few for an all-day wait.
  it('keeps the line where the buses that leave are too few for an all-day wait', async () => {
    const data = await features([{ id: '37', on: ['23:17', '24:17'], end: ['25:17'] }]);
    const rows = data.features.map(f => f.properties!).filter(p => p.stopLeavingValues?.here);
    expect(rows.length).toBeGreaterThan(0);
    for (const p of rows) { delete p.stopHeadways?.here; delete p.stopLeavingValues.here.all; delete p.stopLeavingValues.here.periods; delete p.stopLeavingValues.here.edges; delete p.stopLoneDepartures; p.stopOwnDepartures = { here: { late: 2 } }; }
    expect(lines(data, '37', 'here', 'late')).toEqual(['2 trips from 11 PM–1 AM']);
  });

  // Saskatoon 5 to City Centre at the hub, Saturday 6-9 AM: the direction's list there holds only the path that ends, and 3 buses leave on another.
  it('keeps the line with its own wait where the stop\'s other figures hold only buses that end', async () => {
    const data = await features([QUEBEC_80]);
    for (const { properties: p } of data.features) if (p?.stopLeavingValues?.here) {
      delete p.stopLeavingValues.here.periods;
      p.stopLeavingValues.here.waits = { ...p.stopLeavingValues.here.waits, evening: null };
    }
    expect(lines(data, '80', 'here', 'evening')).toEqual(['every 60']);
  });

  // Saskatoon 5 to City Centre at the hub, Saturday after 11 PM: no line today, and one bus leaves.
  it('never adds a line the published figures don\'t give', async () => {
    const data = await features([QUEBEC_80]);
    for (const { properties: p } of data.features) if (p?.stopLeavingValues?.here) {
      p.stopPeriodCoverageHeadways.here = { ...p.stopPeriodCoverageHeadways.here, evening: null };
      delete p.stopPeriodHeadways.here.evening;
    }
    const unread = { ...data, features: data.features.map(f => ({ ...f, properties: { ...f.properties, stopLeavingValues: undefined } })) };
    expect(lines(unread, '80', 'here', 'evening')).toEqual([]);
    expect(lines(data, '80', 'here', 'evening')).toEqual([]);
  });

  // Dayton 16 to Downtown at 3068, weekday 3-7 PM: its one bus ends there, and it read "Irregular" beside the route's other destination.
  it('gives no words to a line none of whose buses leave', async () => {
    const data = await features([QUEBEC_80]);
    const other = data.features.map(f => ({ ...f, properties: { ...structuredClone(f.properties), headsign: 'Other', stopLeavingValues: undefined } }));
    for (const { properties: p } of other) if (p.stopOwnPeriodHeadways?.here) { p.stopOwnPeriodHeadways.here.evening = 60; delete p.stopPeriodRangeLows; }
    for (const { properties: p } of data.features) if (p?.stopLeavingValues?.here) {
      p.noOwnServiceByPeriod = ['evening'];
      p.stopOwnDepartures.here.evening = 1;
      p.stopLeavingValues.here = { periods: { evening: 20 }, trips: {}, edges: { evening: [0, 0, 0] } };
    }
    expect(lines({ ...data, features: [...data.features, ...other] }, '80', 'here', 'evening')).toEqual(['every 60']);
  });

  // CCTA 3167 to Burlington at 806021, weekday 3-7 PM: 2 buses leave, and the trips filed apart are the same two ("4 trips").
  it('never adds the trips filed apart to the count of those that leave, off the row\'s own path', async () => {
    const data = await features([{ id: '6', on: [...MIDDAY, '6:10', '6:40', '7:10', '7:40', '8:10', '8:40'], branch: ['10:20', '10:50', '11:20', '6:20', '6:50', '7:20', '7:50'], branchOn: ['6:35', '7:35'] }]);
    for (const { properties: p } of data.features) if (p?.stopLeavingValues?.side) p.stopLoneDepartures = { side: [6 * 60 + 35, 7 * 60 + 35] };
    expect(lines(data, '6', 'side', 'amPeak')).toEqual(['2 trips from 6–8 AM']);
  });

  // YCAT 5 at 3rd Street @ Gila Street, weekday midday: loops, some listed in the file by the arrival that closes them.
  it('counts a loop that starts and ends there as a bus that leaves, whichever visit the file lists first', async () => {
    const data = await features([{ id: '5', on: [], loop: ['9:25', '10:25', '11:25', '12:25', '13:25', '14:25'] }]);
    expect(lines(data, '5', 'here', 'midday')).toEqual(['every 60']);
  });

  // PART 1 to Winston-Salem at 7974464, weekday 7-11 PM: "every 60 min until 9:34 PM", and the 9:34 ends there. Strategy, 2026-12-26: "when leaving
  // out ending buses would make a number lower, keep today's number".
  it('never gives a lower number than every bus does, and still names its own last bus', async () => {
    const data = await features([{ id: '1', on: [...MIDDAY, '19:04', '19:34', '20:34'], end: ['21:34'] }]);
    expect(lines(data, '1', 'here', 'evening')).toEqual(['every 60 min until 8:34 PM']);
  });

  it('keeps today\u2019s words where the number stays, unless they name a bus nobody can board', () => {
    const row = (more: object): StopBranch => ({ rKey: 'x::1', headsign: 'Far', directionId: 0, service: { value: 40, provenance: 'stop-specific' } as never, rowHeadway: 40, ownTripsAtStop: true, ...more });
    const kept = (now: object, was: object, last = 1070) => {
      const route = (b: StopBranch) => [{ agencySlug: 'x', shortName: '1', branches: [b] }] as never;
      const features = [{ routeId: '1', directionId: 0, headsign: 'Far', stopLeavingValues: { here: { trips: {}, edges: { pmPeak: [910, last, 5] } } } }] as never;
      const [b] = keepTodaysNumbers(route(row(now)), route(row(was)), 'pmPeak', () => features, () => new Set(['here']))[0].branches;
      return b.periodText ?? `every ${stopRowHeadway(b, 'pmPeak')}`;
    };
    // TheBus 131 at 4525, Saturday 3-7 PM: the 5:50 PM leaves.
    expect(kept({}, { periodText: 'every 40 min until 5:50 PM' })).toBe('every 40 min until 5:50 PM');
    expect(kept({}, { periodText: 'every 40 min until 5:50 PM' }, 1030)).toBe('every 40');
    expect(kept({ periodText: 'every 40 min until 5:10 PM' }, { periodText: 'every 40 min until 5:50 PM' }, 1030)).toBe('every 40 min until 5:10 PM');
    // A lower number: today's, bare where the time it had is no bus to board.
    expect(kept({ rowHeadway: 30 }, {})).toBe('every 40');
    expect(kept({ rowHeadway: 30 }, { periodText: 'every 40 min until 5:50 PM' }, 1030)).toBe('every 40');
    expect(kept({ periodText: 'every 30 min until 5:10 PM' }, {}, 1030)).toBe('every 40 min until 5:10 PM');
    // A higher one stands.
    expect(kept({ rowHeadway: 50 }, {})).toBe('every 50');
  });

  // GO at West Harbour, weekday 3-7 PM: every train of the row ends there, and one filed apart goes on. The branch's reading joined it to another row's train ("every 45").
  it('gives a train filed apart as one trip where the row\u2019s own all end, never a wait', async () => {
    const data = await features([{ id: '47', on: [], end: ['6:25', '6:50', '7:20', '7:40'], branchOn: ['6:35', '7:05', '7:35', '8:05', '8:35'] }]);
    const pieceReadings = { pieces: [{ kind: 'branch', index: 0, stopCount: 1, refStop: 'here', periods: { amPeak: { t: 'reading', v: 45 } }, stops: ['here'] }] };
    for (const { properties: p } of data.features) if (p?.stopOwnDepartures?.here) {
      Object.assign(p, { stopLoneDepartures: { here: [500] }, pieceReadings, stopLeavingValues: { here: { trips: {}, edges: { amPeak: [0, 0, 0] } } } });
      delete p.arriveOnlyStops;
    }
    expect(lines(data, '47', 'here', 'amPeak')).toEqual(['1 trip from 8–9 AM']);
  });

  it('writes nothing where every bus goes on', async () => {
    const data = await features([{ id: '80', on: QUEBEC_80.on }]);
    expect(data.features.some(f => f.properties?.stopLeavingValues)).toBe(false);
  });
});
