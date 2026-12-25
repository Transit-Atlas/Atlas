import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  gateOverrides: { allow: [], allowDrop: false }, readRefreshLive: async () => null, refreshLiveListed: async () => new Set<string>(),
}));

import { agencyIdIssueRows, noteAgencyIds, unnamedAgencyRoutes } from '../leftOutAgencyIds.js';
import { refreshAgency } from '../refresh/refreshAgency.js';

/** Breckenridge's ids (Atlas-Internal#2302), with the routes filed under each. The timetable starts in the future, so the refresh holds it. */
async function feed(routes: Record<string, number>, ids = ['103', '111', '124']): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', `agency_id,agency_name,agency_url,agency_timezone\n${ids.map(id => `${id},Agency ${id},https://example.com,America/Denver`).join('\n')}\n`);
  zip.file('routes.txt', `route_id,agency_id,route_short_name,route_type\n${Object.entries(routes).flatMap(([id, n]) => Array.from({ length: n }, (_, i) => `${id}-${i},${id},${id}-${i},3`)).join('\n')}\n`);
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nA,1,1,1,1,1,1,1,20261220,20270404\n');
  zip.file('trips.txt', 'route_id,service_id,trip_id\n103-0,A,t\n');
  zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\na,First,39.48,-106.04\nb,Second,39.49,-106.04\n');
  zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt,08:00:00,08:00:00,a,1\nt,08:10:00,08:10:00,b,2\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}
const FALL = { 103: 6 }, WINTER = { 103: 6, 111: 3, 124: 1 };

describe('the refresh reports agency ids a config leaves out (CIV-7321)', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-14T15:00:00Z')); });
  afterAll(() => { vi.useRealTimers(); });
  beforeEach(() => { h.notes.length = 0; });

  const refresh = async (agency: AgencyEntry, routes: Record<string, number>) => {
    h.feed = await feed(routes); h.notes.length = 0;
    const { summary } = await refreshAgency(agency, undefined, { log: () => {} });
    return { summary, notes: [...h.notes] };
  };

  it("flags Breckenridge's winter feed after its fall one, once, and holds or adds nothing", async () => {
    const agency = { slug: 'breck-free-ride', name: 'Breckenridge Free Ride', region: 'Colorado', center: [39.48, -106.04], timezone: 'America/Denver', url: '', stopsUrl: '', feedUrl: 'https://example.test/a.zip', agencyId: '103', lastFeedExpiry: '20270101' } as unknown as AgencyEntry;
    const fall = await refresh(agency, FALL);
    expect(fall.notes.map(n => n.text)).toEqual(['not in the config, 0 routes', 'not in the config, 0 routes']);
    const winter = await refresh(agency, WINTER);
    expect(winter.notes).toEqual([
      { slug: 'breck-free-ride', id: '111', text: 'went from 0 routes to 3' },
      { slug: 'breck-free-ride', id: '124', text: 'went from 0 routes to 1' },
    ]);
    expect(winter.summary).toBe(fall.summary);
    expect(agency.agencyId).toBe('103');
    expect((await refresh(agency, WINTER)).notes).toEqual([]);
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
  it('reads nothing with no filter, one agency with no id, or a file it cannot read', async () => {
    expect(await note({}, WINTER)).toEqual([]);
    expect(unnamedAgencyRoutes({ agencies: [{}], routes: [{}] }, '1')).toEqual({});
    const agency = { agencyId: '103', otherAgencyIdRoutes: { 111: 3 } };
    expect(await noteAgencyIds(agency, Buffer.from('not a zip'))).toEqual([]);
    expect(agency.otherAgencyIdRoutes).toEqual({ 111: 3 });
  });
});

describe('one issue per agency and id (CIV-7321)', () => {
  const wf = load(readFileSync('.github/workflows/refresh-feeds.yml', 'utf8')) as { jobs: Record<string, { steps?: { id?: string; run?: string }[] }> };
  const script = Object.values(wf.jobs).flatMap(j => j.steps ?? []).find(s => s.id === 'agency-ids')!.run!;
  /** Runs the step with a stand-in gh that lists `issues` and records every other call. */
  function calls(notes: AgencyIdNote[], issues: { number: number; title: string; state: string }[]): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'agency-ids-'));
    try {
      mkdirSync(join(dir, 'bin')); mkdirSync(join(dir, 'tmp'));
      writeFileSync(join(dir, 'issues.json'), JSON.stringify(issues));
      writeFileSync(join(dir, 'bin/gh'), `#!/bin/bash\nif [ "$2" = list ]; then cat "${dir}/issues.json"; else echo "$2 $3 $4" >> "${dir}/calls"; fi\n`);
      chmodSync(join(dir, 'bin/gh'), 0o755);
      writeFileSync(join(dir, 'calls'), '');
      writeFileSync(join(dir, 'tmp/agency-ids-not-in-config.tsv'), agencyIdIssueRows(notes));
      execFileSync('bash', ['-e', '-c', script], { cwd: dir, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}` }, stdio: 'pipe' });
      return readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const note = { slug: 'breck-free-ride', id: '111', text: 'went from 0 routes to 3' };
  const title = "breck-free-ride: agency id 111 isn't in its config";

  it('files a new one, comments on an open one and reopens a closed one', () => {
    expect(calls([note], [{ number: 4, title: `${title} (old)`, state: 'OPEN' }])).toEqual([`create --title ${title}`]);
    expect(calls([note], [{ number: 7, title, state: 'OPEN' }])).toEqual(['comment 7 --body']);
    expect(calls([note], [{ number: 7, title, state: 'CLOSED' }])).toEqual(['comment 7 --body', 'reopen 7 ']);
    expect(calls([], [])).toEqual([]);
  });
});
