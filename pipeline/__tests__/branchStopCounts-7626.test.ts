import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { attachStopEdges } from '../../shared/stopEdges';
import { buildStopRoutes, stopRowHeadway } from '../../shared/stopRoutes';
import { stopRowWords } from '../../shared/stopRowText';
import type { TimePeriod } from '../../shared/cardTypes';

// CIV-7626, from a feed to the stop card. A line to one place, some of whose buses take a branch: the branch's stops are on no drawn line.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-03T17:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
const min = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
/** `main` buses go start, mid, end; `branch` buses start, branch, end, or stop at the branch where `ends`. Each time is when the bus is at the branch, or passes by it. */
async function card(main: string[], branch: string[], { ends = false } = {}) {
  const zip = new JSZip();
  const file = (name: string, rows: string[]) => zip.file(`${name}.txt`, rows.join('\n'));
  file('agency', ['agency_id,agency_name,agency_url,agency_timezone', 'x,Example,https://example.com,America/Chicago']);
  file('routes', ['route_id,agency_id,route_short_name,route_long_name,route_type', '808,x,808,Main,3']);
  file('calendar', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', 'wk,1,1,1,1,1,0,0,20270101,20271231']);
  file('stops', ['stop_id,stop_name,stop_lat,stop_lon', 'start,Start,42.00,-88.00', 'mid,Mid,42.05,-88.00', 'branch,Branch,42.05,-88.05', 'end,End,42.10,-88.00']);
  const trips = [...main.map((t, i) => [`m${i}`, 'm', t]), ...branch.map((t, i) => [`b${i}`, 'b', t])];
  file('trips', ['route_id,service_id,trip_id,direction_id,trip_headsign,shape_id', ...trips.map(([id, s]) => `808,wk,${id},0,Crystal Lake,${s}`)]);
  file('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(([id, s, t]) => [['start', -10], [s === 'm' ? 'mid' : 'branch', 0], ...(s === 'b' && ends ? [] : [['end', 10]])].map(([stop, at], i) => `${id},${clock(min(t) + Number(at))},${clock(min(t) + Number(at))},${stop},${i + 1}`))]);
  const path = (id: string, pts: number[][]) => pts.map(([lat, lon], i) => `${id},${lat},${lon},${i + 1}`);
  file('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...path('m', [[42, -88], [42.05, -88], [42.1, -88]]), ...path('b', [[42, -88], [42.05, -88.05], ...(ends ? [] : [[42.1, -88]])])]);
  const built = await processAgencyFeeds(await zip.generateAsync({ type: 'nodebuffer' }), [], { slug: 'example' } as never);
  const rows = (JSON.parse(built.geojson).features as GeoJSON.Feature[]).filter(f => f.properties!.stopId == null);
  const features = attachStopEdges(rows as never, JSON.parse(built.stopEdgesJson!), ['branch']) as GeoJSON.Feature[];
  const words = (period: TimePeriod) => buildStopRoutes({
    siblingIdsByAgency: { example: new Set(['branch']) }, routesByAgency: { example: new Set(['808']) },
    layers: { example: { type: 'FeatureCollection', features } }, day: 'Weekday', period,
  }).flatMap(r => r.branches.map(b => { const hw = stopRowHeadway(b, period); return stopRowWords({ hw, periodText: b.periodText, tripsText: b.tripsText }, period).label ?? `every ${hw}`; })).map(s => s.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));
  return { row: rows.find(f => f.properties!.day === 'Weekday')!.properties as Record<string, any>, words };
}
const every = (from: string, to: string, gap: number) => { const out: string[] = []; for (let m = min(from); m <= min(to); m += gap) out.push(clock(m)); return out; };
const MAIN = every('6:28', '17:58', 30);

describe('a stop only a branch of the line serves (CIV-7626)', () => {
  it('Pace 808 at Church/Madison: buses from 9:17 AM to 1:17 PM, and no line from 3 to 7 PM', async () => {
    const { row, words } = await card(MAIN, every('9:17', '13:17', 60));
    expect(row.stopOrder).not.toContain('branch');
    expect(row.stopBranchDepartures).toEqual({ branch: { midday: 5 } });
    expect(row.stopOwnDepartures).not.toHaveProperty('branch');
    expect(words('midday')).toEqual(['every 60']);
    expect(words('pmPeak')).toEqual([]);
  });
  it('legitimate: TransLink 640 at 4967 keeps its line where the branch does run', async () => {
    const { row, words } = await card(MAIN, every('15:05', '18:05', 15));
    expect(row.stopBranchDepartures).toEqual({ branch: { pmPeak: 13 } });
    expect(words('pmPeak')).toEqual(['every 30']); // the line's own words, as today
    expect(words('midday')).toEqual([]);
  });
  it('has no line where every bus on the branch ends there', async () => {
    const { row, words } = await card(MAIN, every('9:17', '13:17', 60), { ends: true });
    expect(row.stopBranchDepartures).toEqual({ branch: {} });
    expect(words('midday')).toEqual([]);
  });
});
