import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
// CIV-3296: the agency's route file, without the network (Hamilton route_id 5780 is the route riders know as 02).
// CIV-6088: TTC's timetable routes are listed too, so a name outside it (9999) is unknown while theirs is no_analysis.
vi.mock('../routeNames.js', () => ({ routeNames: async (slug: string) => new Map(slug === 'hamilton' ? [['5780', { shortName: '02', displayName: 'BARTON' }]] : slug === 'ttc' ? ['29', '35', '36', '505', '510', '512'].map(r => [r, { shortName: r, displayName: '' }] as const) : []) }));
import liveDashboard from '../live-dashboard.js';

const get = async (q: string) => { const res = await liveDashboard.fetch(new Request(`http://localhost/api/live-dashboard?${q}`)); return { status: res.status, body: await res.json() as Record<string, unknown> }; };

describe('live-dashboard API: always a status and a reason, never a bare 404 or empty body', () => {
  afterEach(() => { delete process.env.LIVE_SEGMENTS_DIR; });

  it('asks for an agency and a route', async () => {
    const r = await get('agency=ttc');
    expect(r.status).toBe(400);
    expect(r.body.status).toBe('unknown_route');
    expect(String(r.body.reason)).toMatch(/route/);
  });
  it('says an unknown route is unknown, without reading any file', async () => {
    expect((await get('agency=ttc&route=../../etc/passwd')).body.status).toBe('unknown_route');
    expect((await get('agency=nowhere&route=1')).body.status).toBe('unknown_route');
  });
  // CIV-2000: the 512 has no hand-set hold; the quality check decides on its own file, as for every route.
  it('judges the 512 by the quality check, held only while its file fails it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-dash-'));
    process.env.LIVE_SEGMENTS_DIR = dir;
    const v3 = (swap: number) => ({ schema: 3, window: { days: 7, dates: [] }, swaps: { rate: swap, reassigned: 0, dropped: 0 }, adherence: { timepoints: { all: { overall: { n: 900 } } } } });
    writeFileSync(join(dir, 'ttc-512-segments.json'), JSON.stringify({ generatedAt: 'x', v3: v3(0.15) }));
    expect((await get('agency=ttc&route=512')).body.status).toBe('held');
    writeFileSync(join(dir, 'ttc-512-segments.json'), JSON.stringify({ generatedAt: 'x', v3: v3(0.03) }));
    expect((await get('agency=ttc&route=512')).body).toMatchObject({ status: 'ready', route: '512' });
  });
  it('says an analysis is missing or old, with no Mac command (CIV-2914)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-dash-'));
    process.env.LIVE_SEGMENTS_DIR = dir;
    const missing = await get('agency=ttc&route=505');
    expect(missing.body.status).toBe('no_analysis');
    expect(String(missing.body.reason)).toBe('Atlas has no analysis for 505 yet.');
    writeFileSync(join(dir, 'ttc-505-segments.json'), JSON.stringify({ generatedAt: 'x', segments: [] }));
    const old = await get('agency=ttc&route=505');
    expect(old.body.status).toBe('no_analysis');
    expect(String(old.body.reason)).toMatch(/older version/);
    expect(String(old.body.reason)).not.toMatch(/npm|npx/);
  });
  it('serves the v3 block when it exists', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-dash-'));
    process.env.LIVE_SEGMENTS_DIR = dir;
    writeFileSync(join(dir, 'ttc-510-segments.json'), JSON.stringify({ generatedAt: '2026-10-15T00:00:00Z', v3: { schema: 3, window: { days: 7, dates: [] } } }));
    const r = await get('agency=ttc&route=510');
    expect(r.body).toMatchObject({ status: 'ready', route: '510', replacementBuses: false });
    expect(String(r.body.note)).toMatch(/about 2–3 min late/);
  });
  it('serves any route whose analysis file is listed (a bus route), and holds one that fails the quality checks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-dash-'));
    process.env.LIVE_SEGMENTS_DIR = dir;
    const v3 = (swap: number) => ({ schema: 3, window: { days: 7, dates: [] }, swaps: { rate: swap, reassigned: 0, dropped: 0 }, adherence: { timepoints: { all: { overall: { n: 900 } } } } });
    writeFileSync(join(dir, 'ttc-29-segments.json'), JSON.stringify({ generatedAt: 'x', v3: v3(0.02) }));
    writeFileSync(join(dir, 'ttc-35-segments.json'), JSON.stringify({ generatedAt: 'x', v3: v3(0.2) }));
    expect((await get('agency=ttc&route=29')).body).toMatchObject({ status: 'ready', route: '29' });
    const held = await get('agency=ttc&route=35');
    expect(held.body.status).toBe('held');
    expect(String(held.body.reason)).toMatch(/TTC 35 is held back: about 20% of its trips/);
    // CIV-2000: with its gaps-only figures for Studio, never its delays.
    expect(held.body).toMatchObject({ route: '35', v3: { schema: 3, stops: [], buildup: [] } });
    expect((held.body.v3 as { adherence: { timepoints: { all: { overall: { n: number } } } } }).adherence.timepoints.all.overall.n).toBe(0);
    // Its line is judged on the full file, not on the gaps-only copy (which would read as having no stop times).
    expect(String(held.body.line)).toMatch(/^Its delays are hidden because about 20% of its trips/);
    // CIV-3825, CIV-6088: a timetable route Live follows (TTC 36) with no file yet has no analysis; a name outside the timetable (9999) is unknown.
    expect((await get('agency=ttc&route=36')).body.status).toBe('no_analysis');
    expect((await get('agency=ttc&route=9999')).body.status).toBe('unknown_route');
  });
  it('finds a route the build keyed by route_id when asked by its number (CIV-3296, #1993)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-dash-'));
    process.env.LIVE_SEGMENTS_DIR = dir;
    const v3 = { schema: 3, window: { days: 7, dates: [] }, swaps: { rate: 0.01, reassigned: 0, dropped: 0 }, adherence: { timepoints: { all: { overall: { n: 900 } } } } };
    writeFileSync(join(dir, 'hamilton-5780-segments.json'), JSON.stringify({ generatedAt: 'x', v3 }));
    writeFileSync(join(dir, 'hamilton-agency.json'), JSON.stringify({ routes: [{ route: '5780', shortName: '02', longName: 'Barton', titleLabel: '2 Barton' }] }));
    // CIV-6166: with the row's own names, for the map card's title rule.
    expect((await get('agency=hamilton&route=02')).body).toMatchObject({ status: 'ready', route: '02', routeTitle: '2 Barton', routeName: { shortName: '02', longName: 'Barton' } });
    expect((await get('agency=hamilton&route=03')).body.status).toBe('unknown_route');
  });
});
