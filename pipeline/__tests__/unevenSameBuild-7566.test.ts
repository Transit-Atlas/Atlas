import JSZip from 'jszip';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { stampFree } from '../agencyReusePlan.js';

// CIV-7566: an agency's files are reused only while they match, so marks that changed between builds of one timetable would send every agency's files again each time.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterAll(() => { vi.useRealTimers(); });

/** Hamilton 41's buses at stop 3252, 6–9 AM: waits of 4 to 23 minutes. */
const MEADOWLANDS = '6:09 6:32 6:52 7:12 7:32 7:38 7:48 7:52 8:07 8:22 8:24 8:31 8:35 8:37 8:52'.split(' ');

async function feed(): Promise<Buffer> {
  const zip = new JSZip();
  const file = (name: string, rows: string[]) => zip.file(`${name}.txt`, rows.join('\n'));
  file('agency', ['agency_id,agency_name,agency_url,agency_timezone', 'x,Example,https://example.com,America/Toronto']);
  file('routes', ['route_id,agency_id,route_short_name,route_long_name,route_type', '41,x,41,Main,3']);
  file('calendar', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', 'all,1,1,1,1,1,1,1,20270101,20271231']);
  file('stops', ['stop_id,stop_name,stop_lat,stop_lon', 'start,Start,43.25,-79.87', 'mid,Mid,43.24,-79.90', 'end,End,43.23,-79.93']);
  file('trips', ['route_id,service_id,trip_id,direction_id,trip_headsign,shape_id', ...MEADOWLANDS.map((_, i) => `41,all,t${i},0,Meadowlands Terminal,s`)]);
  const clock = (time: string, more: number) => { const [h, m] = time.split(':').map(Number), at = h * 60 + m + more; return `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}:00`; };
  file('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...MEADOWLANDS.flatMap((time, i) => ['start', 'mid', 'end'].map((stop, k) => `t${i},${clock(time, k * 6)},${clock(time, k * 6)},${stop},${k + 1}`))]);
  file('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', 's,43.25,-79.87,1', 's,43.24,-79.90,2', 's,43.23,-79.93,3']);
  return zip.generateAsync({ type: 'nodebuffer' });
}

it('writes the same marks in a later build of the same timetable by another commit', async () => {
  const zip = await feed();
  const build = async (at: string, commit: string, run: string) => {
    vi.setSystemTime(new Date(at)); vi.stubEnv('GITHUB_SHA', commit); vi.stubEnv('GITHUB_RUN_ID', run);
    return stampFree((await processAgencyFeeds(zip, [], { slug: 'example' } as never)).stopEdgesJson!);
  };
  try {
    const first = await build('2027-02-03T17:00:00Z', 'a'.repeat(40), '1');
    expect(JSON.stringify(JSON.parse(first).uneven)).toMatch(/"13-23/);
    expect(await build('2027-02-10T18:30:00Z', 'b'.repeat(40), '2')).toBe(first);
  } finally { vi.unstubAllEnvs(); }
});
