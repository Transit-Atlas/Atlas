import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { keepsWordsByName, KEPT_STOP_LINES } from '../../shared/cutTripStops';
import type { DayType } from '../../shared/dayTypes';
import type { PeriodKey } from '../../shared/rules/periods';
import { buildStopRoutes, stopRoutePeriodBits } from '../../shared/stopRoutes';

// CIV-7449 (Strategy, 2026-12-28), from a feed to the words on the stop card: one line of each kind that goes, and the two that stay by name.
// Every bus below is one the agency's file has in the week of December 21, 2026; the rest of its route is a plain daytime
// line that ends there and another that starts there, unless the bus is part of its whole weekday (`whole`).
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T17:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

/** A call: its stop, its time, and "closed" where nobody may get on or off. */
type Call = [stop: string, time: string, closed?: 'closed'];
interface Line { slug?: string; route: string; stop: string; day?: DayType; period: PeriodKey; sign: string; buses: Array<{ calls: Call[]; dates?: string[] }>; /** `buses` are all it runs that day. */ whole?: true; /** Bays of one station. */ station?: string[]; /** The feed's name for a point it gives no place. */ nowhere?: string }
const WEEK = { Weekday: '1,1,1,1,1,0,0', Saturday: '0,0,0,0,0,1,0', Sunday: '0,0,0,0,0,0,1' };

async function cardOf({ slug = 'x', route, stop, day = 'Weekday', period, sign, buses, whole, station = [], nowhere }: Line) {
  const zip = new JSZip(), file = (name: string, rows: string[]) => zip.file(`${name}.txt`, rows.join('\n'));
  const hourly = (from: string, to: string): Line['buses'] => (whole ? [] : Array.from({ length: 8 }, (_, i) => ({ calls: [[from, `${9 + i}:00`], [to, `${9 + i}:20`]] })));
  const back = hourly(stop, 'last'), all: Line['buses'] = [...back, ...hourly('first', stop), ...buses], stops = [...new Set(all.flatMap(bus => bus.calls.map(([id]) => id)))];
  file('agency', ['agency_id,agency_name,agency_url,agency_timezone', 'x,Example,https://example.com,America/New_York']);
  file('routes', ['route_id,agency_id,route_short_name,route_long_name,route_type', `${route},x,${route},Main,3`]);
  file('calendar', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', `all,${WEEK[day]},20261101,20270331`]);
  file('calendar_dates', ['service_id,date,exception_type', ...all.flatMap((bus, i) => (bus.dates ?? []).map(date => `only${i},${date},1`))]);
  file('stops', ['stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station', ...(station.length ? ['station,Station,40.02,-80.02,1,'] : []),
    ...stops.map((id, i) => (id === nowhere ? `${id},buffer (not a stop),0,0,0,` : `${id},Stop ${id},${40 + i / 100},${-80 - i / 100},0,${station.includes(id) ? 'station' : ''}`))]);
  file('trips', ['route_id,service_id,trip_id,direction_id,trip_headsign', ...all.map((bus, i) => `${route},${bus.dates ? `only${i}` : 'all'},t${i},${i < back.length ? '1,Back' : `0,${sign}`}`)]);
  file('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type',
    ...all.flatMap((bus, i) => bus.calls.map(([id, time, closed], at) => `t${i},${time}:00,${time}:00,${id},${at + 1},${closed ? '1,1' : '0,0'}`))]);
  const { geojson, stopEdgesJson } = await processAgencyFeeds(await zip.generateAsync({ type: 'nodebuffer' }), [], { slug } as never);
  const layer = JSON.parse(geojson) as GeoJSON.FeatureCollection, { leaving } = JSON.parse(stopEdgesJson!);
  const words = (counted: boolean) => buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set([stop]) }, routesByAgency: { [slug]: new Set([route]) },
    routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits(layer.features.map(f => f.properties).filter(p => p?.stopId === stop) as never) },
    layers: { [slug]: layer }, day, period, ...(counted ? { leavingByAgency: { [slug]: { hours: leaving, stationOf: () => undefined } } } : {}),
  }).map(r => (r.noNumber ? r.noNumber.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') : 'rows'));
  return { before: words(false), now: words(true) };
}

const HOUSTON_237: Line = { slug: 'metrohouston', route: '237', stop: '11605', period: 'overnight', sign: 'DOWNTOWN', whole: true,
  buses: [['05:36', '05:46'], ['06:06', '06:16'], ['06:29', '06:39'], ['07:15', '07:25']].map(([leaves, ends]) => ({ calls: [['11605', leaves], ['90994', ends, 'closed']] })) };
const FRIDAYS = ['20261204', '20261211', '20261218', '20261225', '20270101', '20270108'];
const VALLEY_METRO_685: Line = { slug: 'valleymetro', route: '685', stop: '2014', period: 'overnight', sign: 'Ajo', buses: [
  { calls: [['first', '26:20'], ['2014', '26:45']] }, { calls: [['2014', '27:06'], ['20063', '27:20'], ['7737', '27:35']], dates: FRIDAYS }] };

describe('a stop card line that goes (CIV-7449)', () => {
  it.each<[string, Line]>([
    ['nobody can get off later, and the bus turns round (LA Metro 665 at Indiana / Olympic)',
      { route: '665', stop: '19', period: 'overnight', sign: 'Indiana', buses: [{ calls: [['first', '05:05'], ['19', '05:25'], ['5461', '05:26', 'closed']] }] }],
    ['nobody can get off later, and the bus leaves again as another route (Buffalo 11 at South Division & Washington)',
      { route: '11', stop: '52010', period: 'overnight', sign: 'Downtown', buses: [{ calls: [['first', '05:10'], ['52010', '05:44'], ['51990', '05:45', 'closed']] }] }],
    ['the bus only goes to its last stop in the same station (Broward 14 at Hillsboro / Powerline)',
      { route: '14', stop: '4800', period: 'overnight', sign: 'Hillsboro', station: ['4800', '2964'], buses: [{ calls: [['first', '05:10'], ['4800', '05:39'], ['2964', '05:41']] }] }],
    ['buses leave on public holidays only (IndyGo 10 at 300 N Shortridge Rd)',
      { route: '10', stop: '55001', period: 'evening', sign: 'Shortridge Rd', buses: [{ calls: [['first', '18:50'], ['55001', '19:19']] }, { calls: [['55001', '19:39'], ['50696', '19:41'], ['last', '20:30']], dates: ['20261225', '20270101'] }] }],
    ['buses leave, but not in the week the card shows (Kelowna 24 at Westbank Exchange)',
      { route: '24', stop: '140005', day: 'Saturday', period: 'evening', sign: 'Shannon Ridge', buses: [{ calls: [['first', '19:10'], ['140005', '19:33']] }, { calls: [['140005', '19:35'], ['103595', '19:40'], ['last', '20:00']], dates: ['20261219', '20270102'] }] }],
    ['the bus goes on only to a point that isn\'t a stop (Brownsville 61 at TL-519)',
      { route: 'TL-61', stop: 'TL-519', period: 'evening', sign: 'Downtown', nowhere: 'TL-1', buses: [{ calls: [['first', '19:10'], ['TL-519', '19:33'], ['TL-1', '19:35']] }] }],
    ['the ferry only arrives (Point Defiance)',
      { route: '1621', stop: '16', period: 'late', sign: 'Point Defiance', buses: [{ calls: [['first', '23:05'], ['16', '23:20']] }] }],
  ])('%s', async (_, line) => {
    const { before, now } = await cardOf(line);
    expect(before).toHaveLength(1);
    expect(before).not.toEqual(['rows']);
    expect(now).toEqual([]);
  });
});

describe('the lines that stay by name (CIV-7449, CIV-7802)', () => {
  it('names four, each in one part of one day', () => expect([...KEPT_STOP_LINES]).toEqual([
    'metrohouston::237|11605|Weekday|overnight', 'valleymetro::685|2014|Weekday|overnight', 'cta::82|11177|Saturday|overnight', 'cta::82|15673|Saturday|overnight']));
  it.each([['Houston 237 at Baytown Park & Ride', HOUSTON_237, 'Runs only from 5–6 AM'], ['Valley Metro 685 at Thomas Rd & Desert Sky TC', VALLEY_METRO_685, '1 trip from 2–3 AM']])('%s keeps today\'s words', async (_, line, words) => {
    const { before, now } = await cardOf(line);
    expect(now).toEqual(before);
    expect(now).toEqual([words]);
  });
  it('legitimate: without its name Houston\'s goes', async () => expect((await cardOf({ ...HOUSTON_237, slug: 'other' })).now).toEqual([]));
  it('legitimate: a name holds no other part of the day, day or stop', () => {
    const held = (day: string, period: string, stops = ['11605']) => keepsWordsByName('metrohouston', ['237'], stops, day, period);
    expect(held('Weekday', 'overnight')).toBe(true);
    expect([held('Weekday', 'late'), held('Saturday', 'overnight'), held('Weekday', 'overnight', ['90994'])]).toEqual([false, false, false]);
  });
  // CIV-7802: Friday night's last bus is on Saturday's list, so the count is one too many at these two stops of Chicago's 82.
  it.each(['11177', '15673'])('Chicago 82 at %s keeps its words from 2 to 6 AM on Saturday, and on no other day', stop => {
    const held = (day: string, period: string, at = stop) => keepsWordsByName('cta', ['82'], [at], day, period);
    expect(held('Saturday', 'overnight')).toBe(true);
    expect([held('Sunday', 'overnight'), held('Weekday', 'overnight'), held('Saturday', 'late'), held('Saturday', 'overnight', '11178')]).toEqual([false, false, false, false]);
  });
});
