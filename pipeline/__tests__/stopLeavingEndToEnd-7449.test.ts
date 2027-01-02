import JSZip from 'jszip';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { stampFree } from '../agencyReusePlan.js';
import { leavingHoursIn } from '../../shared/leavingHours';
import { emptyAgencyStopEdges } from '../../shared/stopEdges';

// CIV-7449, from a feed to the stop-edges file. LA Metro 76 at 18th / Olive (7256): the bus goes on only to Terminal 28, a layover closed to riders.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-03T17:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

async function feed(goesOn = false): Promise<Buffer> {
  const zip = new JSZip();
  const file = (name: string, rows: string[]) => zip.file(`${name}.txt`, rows.join('\n'));
  file('agency', ['agency_id,agency_name,agency_url,agency_timezone', 'x,Example,https://example.com,America/Los_Angeles']);
  file('routes', ['route_id,agency_id,route_short_name,route_long_name,route_type', '76,x,76,Main,3']);
  file('calendar', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', 'all,1,1,1,1,1,1,1,20270101,20271231']);
  file('stops', ['stop_id,stop_name,stop_lat,stop_lon', 'start,Start,34.05,-118.20', 'mid,Mid,34.04,-118.23', '7256,18th / Olive,34.03,-118.26', 'layover,Terminal 28,34.02,-118.27', 'beyond,Beyond,34.02,-118.28']);
  file('trips', ['route_id,service_id,trip_id,direction_id,trip_headsign,shape_id', ...['a', 'b', ...(goesOn ? ['c'] : [])].map(id => `76,all,${id},0,Downtown,s`)]);
  const times = (id: string, hour: number, end: [string, number, number] = ['layover', 25, 1]) => [['start', 0, 0], ['mid', 10, 0], ['7256', 20, 0], end].map(([stop, min, closed], i) => `${id},${hour}:${String(min).padStart(2, '0')}:00,${hour}:${String(min).padStart(2, '0')}:00,${stop},${i + 1},${closed},${closed}`);
  file('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type', ...times('a', 10), ...times('b', 12), ...(goesOn ? times('c', 11, ['beyond', 25, 0]) : [])]);
  file('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', 's,34.05,-118.20,1', 's,34.04,-118.23,2', 's,34.03,-118.26,3', 's,34.02,-118.27,4']);
  return zip.generateAsync({ type: 'nodebuffer' });
}

it('saves the buses leaving each stop, and a real zero where they go on only to a stop closed to riders', async () => {
  const { stopEdgesJson } = await processAgencyFeeds(await feed(), [], { slug: 'example' } as never);
  const saved = JSON.parse(stopEdgesJson!).leaving['76'];
  for (const day of [0, 1, 2]) {
    expect(leavingHoursIn(saved.mid[day], 'midday')).toEqual({ 10: 1, 12: 1 });
    expect(leavingHoursIn(saved['7256'][day], 'midday')).toEqual({});
  }
});

// LA Metro 35 at Washington / Fairfax (16530), 11 PM to midnight: one bus goes on into town and one only to the closed terminal, and the line said 2 trips.
it('counts only the bus that goes on to an open stop where others go on only to a closed one', async () => {
  const { stopEdgesJson } = await processAgencyFeeds(await feed(true), [], { slug: 'example' } as never);
  const saved = JSON.parse(stopEdgesJson!).leaving['76'];
  expect(leavingHoursIn(saved.mid[0], 'midday')).toEqual({ 10: 1, 11: 1, 12: 1 });
  expect(leavingHoursIn(saved['7256'][0], 'midday')).toEqual({ 11: 1 });
});

// CIV-7591: CIV-6243 brings lines back by their own count of buses, so it must know the count leaves out the ones that end. A stop's own values can't say so: they are written only where one changes.
it('marks every stop-edges file whose counts leave out the buses that end, and nothing else in it moves', async () => {
  for (const goesOn of [false, true]) {
    const { ownLeaving, ...rest } = JSON.parse((await processAgencyFeeds(await feed(goesOn), [], { slug: 'example' } as never)).stopEdgesJson!);
    expect(ownLeaving).toBe(true);
    // `fewBuses` comes with CIV-7593, whichever of the two merges first. With the third bus, the file has their hours too (`threeBuses`, CIV-6924).
    expect(Object.keys(rest).filter(key => key !== 'fewBuses').sort()).toEqual(['edges', 'leaving', ...(goesOn ? ['threeBuses'] : []), 'version']);
  }
  expect(emptyAgencyStopEdges()).toEqual({ version: 1, edges: {} });
});

// CIV-7591: an agency's files are reused only while they match, so a mark that changed between builds would send every agency's files again each time.
it('writes the same stop-edges file, mark included, in a later build by another commit', async () => {
  const zip = await feed();
  const build = async (at: string, commit: string, run: string) => {
    vi.setSystemTime(new Date(at)); vi.stubEnv('GITHUB_SHA', commit); vi.stubEnv('GITHUB_RUN_ID', run);
    return stampFree((await processAgencyFeeds(zip, [], { slug: 'example' } as never)).stopEdgesJson!);
  };
  try {
    const first = await build('2027-02-03T17:00:00Z', 'a'.repeat(40), '1');
    expect(JSON.parse(first).ownLeaving).toBe(true);
    expect(await build('2027-02-10T18:30:00Z', 'b'.repeat(40), '2')).toBe(first);
  } finally { vi.unstubAllEnvs(); vi.setSystemTime(new Date('2027-02-03T17:00:00Z')); }
});
