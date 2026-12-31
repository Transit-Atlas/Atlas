import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { load } from 'js-yaml';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgencyIdNote } from '../leftOutAgencyIds.js';
import type { AgencyEntry } from '../refresh/types.js';

const h = vi.hoisted(() => ({ feed: null as Buffer | null, notes: [] as AgencyIdNote[] }));
vi.mock('../r2.js', async original => ({
  ...await original<typeof import('../r2.js')>(),
  getR2Client: () => { throw new Error('no R2 in this test'); },
  r2Get: async () => null, r2GetArchive: async () => null, r2GetArchiveBuffer: async () => null,
  r2List: async () => [], r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2ListArchiveObjectsLive: async () => [],
  r2Put: async (key: string) => key, r2PutArchive: async () => {}, r2PutArchiveJson: async () => {},
}));
vi.mock('../feedPeek.js', async original => ({ ...await original<typeof import('../feedPeek.js')>(), downloadFeed: async () => h.feed }));
vi.mock('../refresh/state.js', () => ({
  agencyIdNotes: h.notes, forceRefresh: false, gateChecked: [], gateFlags: [], gateRegistry: [], gateRunPeers: [],
  gateOverrides: { allow: [], allowDrop: false }, readHiddenPeer: async () => null, readRefreshLive: async () => null, refreshLiveListed: async () => new Set<string>(),
}));

import { reportAgencyIds } from '../../scripts/ops/agency-id-issues.js';
import { agencyIdIssueTitle, noteAgencyIds, unnamedAgencyRoutes } from '../leftOutAgencyIds.js';
import { refreshAgency } from '../refresh/refreshAgency.js';

/** Breckenridge's ids (Atlas-Internal#2302), with the routes filed under each. The timetable starts in the future, so the refresh holds it. */
const feed = (routes: Record<string, number>, ids = ['103', '111', '124']): Promise<Buffer> => feedOf(
  `agency_id,agency_name,agency_url,agency_timezone\n${ids.map(id => `${id},Agency ${id},https://example.com,America/Denver`).join('\n')}\n`,
  `route_id,agency_id,route_short_name,route_type\n${Object.entries(routes).flatMap(([id, n]) => Array.from({ length: n }, (_, i) => `${id}-${i},${id},${id}-${i},3`)).join('\n')}\n`, '103-0');

/** The agency and route tables Breckenridge published in summer 2026 (saved October 12) and for winter 26/27 (its file on December 25), as they are but for the agencies' contact columns. */
const real = (season: 'fall' | 'winter'): Promise<Buffer> => {
  const table = (name: string) => readFileSync(new URL(`fixtures/breck-free-ride-7321/${season}-${name}.txt`, import.meta.url), 'utf8');
  return feedOf(table('agency'), table('routes'), '2561');
};

async function feedOf(agencies: string, routes: string, tripRoute: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', agencies);
  zip.file('routes.txt', routes);
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nA,1,1,1,1,1,1,1,20261220,20270404\n');
  zip.file('trips.txt', `route_id,service_id,trip_id\n${tripRoute},A,t\n`);
  zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\na,First,39.48,-106.04\nb,Second,39.49,-106.04\n');
  zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt,08:00:00,08:00:00,a,1\nt,08:10:00,08:10:00,b,2\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}
const WINTER = { 103: 6, 111: 3, 124: 1 };

describe('the refresh reports agency ids a config leaves out (CIV-7321)', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-14T15:00:00Z')); });
  afterAll(() => { vi.useRealTimers(); });
  beforeEach(() => { h.notes.length = 0; });

  /** What agency-id-issues.ts keeps on the config once each issue exists. */
  const reported = (agency: AgencyEntry, notes: AgencyIdNote[]) => { for (const n of notes) agency.otherAgencyIdRoutes = { ...agency.otherAgencyIdRoutes, [n.id]: n.routes }; };
  const refresh = async (agency: AgencyEntry, season: 'fall' | 'winter') => {
    h.feed = await real(season); h.notes.length = 0;
    const { summary } = await refreshAgency(agency, undefined, { log: () => {} });
    return { summary, notes: [...h.notes] };
  };

  it("flags Breckenridge's winter feed after its fall one, once, and holds or adds nothing", async () => {
    const agency = { slug: 'breck-free-ride', name: 'Breckenridge Free Ride', region: 'Colorado', center: [39.48, -106.04], timezone: 'America/Denver', url: '', stopsUrl: '', feedUrl: 'https://example.test/a.zip', agencyId: '103', lastFeedExpiry: '20270101' } as unknown as AgencyEntry;
    const fall = await refresh(agency, 'fall');
    expect(fall.notes.map(n => n.text)).toEqual(['not in the config, 0 routes', 'not in the config, 0 routes']);
    expect((await refresh(agency, 'fall')).notes).toEqual(fall.notes); // not reported yet, so said again
    reported(agency, fall.notes);
    const winter = await refresh(agency, 'winter');
    expect(winter.notes).toEqual([
      { slug: 'breck-free-ride', id: '111', text: 'went from 0 routes to 3', routes: 3 },
      { slug: 'breck-free-ride', id: '124', text: 'went from 0 routes to 1', routes: 1 },
    ]);
    expect(winter.summary).toBe(fall.summary);
    expect(agency.agencyId).toBe('103');
    reported(agency, winter.notes);
    expect((await refresh(agency, 'winter')).notes).toEqual([]);
  });
});

describe('which ids count (CIV-7321)', () => {
  const note = async (agency: { agencyId?: unknown; otherAgencyIdRoutes?: Record<string, number> }, routes: Record<string, number>, ids?: string[]) => (await noteAgencyIds(agency, await feed(routes, ids))).map(c => `${c.id} ${c.text}`);

  it('says nothing when an id loses routes, and again when they come back, even if the feed dropped the id', async () => {
    const agency = { agencyId: '103', otherAgencyIdRoutes: { 111: 3, 124: 1 } };
    expect(await note(agency, { 103: 6, 124: 1 }, ['103', '124'])).toEqual([]);
    expect(await note(agency, WINTER)).toEqual(['111 went from 0 routes to 3']);
  });
  it('forgets an id once the config names it', async () => {
    const agency = { agencyId: ['103', '111'], otherAgencyIdRoutes: { 111: 3, 124: 1 } };
    expect(await note(agency, WINTER)).toEqual([]);
    expect(agency.otherAgencyIdRoutes).toEqual({ 124: 1 });
  });
  it('with an exclude list, also counts an id the list does not name, which goes on the map', async () => {
    expect(await note({ agencyId: { exclude: ['111'] }, otherAgencyIdRoutes: { 103: 6, 111: 3 } }, WINTER)).toEqual(['124 not in the config, 1 route']);
  });
  it('an id the list leaves out by name is no news when first seen, and says so when it gains routes', async () => {
    const agency: { agencyId: unknown; otherAgencyIdRoutes?: Record<string, number> } = { agencyId: { exclude: ['111', '124'] } };
    expect(await note(agency, { 103: 6, 124: 1 })).toEqual(['103 not in the config, 6 routes']);
    expect(agency.otherAgencyIdRoutes).toEqual({ 111: 0, 124: 1 });
    expect(await note({ ...agency, otherAgencyIdRoutes: { 103: 6, 111: 0, 124: 1 } }, WINTER)).toEqual(['111 left out by the config, went from 0 routes to 3']);
  });
  it('reads nothing with no filter, one agency with no id, or a file it cannot read', async () => {
    expect(await note({}, WINTER)).toEqual([]);
    expect(unnamedAgencyRoutes({ agencies: [{}], routes: [{}] }, '1')).toEqual({});
    const agency = { agencyId: '103', otherAgencyIdRoutes: { 111: 3 } };
    expect(await noteAgencyIds(agency, Buffer.from('not a zip'))).toEqual([]);
    expect(agency.otherAgencyIdRoutes).toEqual({ 111: 3 });
  });
});

describe('one issue per agency and id (CIV-7321)', () => {
  const note: AgencyIdNote = { slug: 'breck-free-ride', id: '111', text: 'went from 0 routes to 3', routes: 3 };
  const title = "breck-free-ride: agency id 111 isn't in its config";
  /** Runs the report against a stand-in issue list; `fail` is a call that errors. */
  async function run(notes: AgencyIdNote[], issues: { number: number; title: string; state: string }[], fail?: string) {
    const calls: string[] = [], kept: string[] = [];
    const failed = await reportAgencyIds(notes, async (path, init) => {
      const call = `${init?.method ?? 'GET'} ${path.split('?')[0]}`;
      if (init?.method) calls.push(call);
      if (call === fail) throw new Error('HTTP 502');
      return { json: async () => issues };
    }, n => { kept.push(`${n.id}=${n.routes}`); });
    return { calls, kept, failed: failed.map(n => n.id) };
  }

  it('files a new one, comments on an open one and reopens a closed one', async () => {
    expect((await run([note], [{ number: 4, title: `${title} (old)`, state: 'open' }])).calls).toEqual(['POST /issues']);
    expect((await run([note], [{ number: 7, title, state: 'open' }])).calls).toEqual(['POST /issues/7/comments']);
    expect((await run([note], [{ number: 7, title, state: 'closed' }])).calls).toEqual(['PATCH /issues/7', 'POST /issues/7/comments']);
    expect((await run([], [])).calls).toEqual([]);
  });
  it('a failed call keeps no count for that id, and the others are still reported', async () => {
    const other = { ...note, id: '124', routes: 1 };
    expect(await run([note, other], [{ number: 7, title, state: 'open' }], 'POST /issues/7/comments')).toEqual({ calls: ['POST /issues/7/comments', 'POST /issues'], kept: ['124=1'], failed: ['111'] });
  });
  it('files nothing when the list of issues cannot be read', async () => {
    await expect(run([note], [], 'GET /issues')).rejects.toThrow('HTTP 502');
  });
  it('the refresh runs it', () => {
    const wf = load(readFileSync('.github/workflows/refresh-feeds.yml', 'utf8')) as { jobs: Record<string, { steps?: { id?: string; run?: string }[] }> };
    expect(Object.values(wf.jobs).flatMap(j => j.steps ?? []).find(x => x.id === 'agency-ids')!.run).toContain('scripts/ops/agency-id-issues.ts');
  });
  it('an id left out by name is never called missing from the config', () => {
    expect(agencyIdIssueTitle({ ...note, slug: 'guadalajara', id: 'PV', leftOut: true })).toBe('guadalajara: agency id PV is left out by its config and gained routes');
  });
});
