import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyseArchivedAgency } from '../live/liveArchiveAnalysis';
import { newestTimetable } from '../live/live-agency-summary';

// CIV-6682: each route's analysis rebuilt the whole agency summary, reading every route's file again.
const dirs: string[] = [];
const work = () => { const d = mkdtempSync(join(tmpdir(), 'live-6682-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** Runs an agency of three routes with stand-in scripts (`fails`: a route whose analysis fails; `stops`: the timetable has its stops). */
function analyse({ fails, stops = true }: { fails?: string; stops?: boolean } = {}) {
  const w = work();
  const calls: { script: string; args: string[] }[] = [];
  const run = (script: string, args: string[]) => {
    calls.push({ script, args });
    const arg = (name: string) => args[args.indexOf(name) + 1];
    if (script.includes('live-fetch-archive')) { mkdirSync(arg('--out'), { recursive: true }); for (const r of ['1', '2', '3']) writeFileSync(join(arg('--out'), `${r}-2026-12-13.jsonl`), '{}\n'); }
    if (script.includes('live-gtfs-for-window')) {
      const feed = join(arg('--feeds-dir'), '2026-12-01');
      mkdirSync(feed, { recursive: true });
      writeFileSync(join(feed, 'trips.txt'), 'route_id\n');
      writeFileSync(join(feed, 'routes.txt'), 'route_id,route_short_name\n1,1\n');
      if (stops) writeFileSync(join(feed, 'stops.txt'), 'stop_id,stop_lat,stop_lon\n');
    }
    if (script.includes('live-segment-delay')) { if (arg('--route') === fails) return false; writeFileSync(arg('--out'), '{}'); }
    return true;
  };
  const file = () => existsSync(join(w, 'out', 'kingston-agency.json'));
  const early: boolean[] = [];
  const { routes } = analyseArchivedAgency('kingston', { work: w, days: 15, run: (s, a) => { early.push(file()); return run(s, a); } });
  return { calls, routes, early, written: file(), summaries: calls.filter(c => c.script.includes('live-agency-summary')) };
}

describe('the agency summary in a batch of routes (CIV-6682)', () => {
  it('is built once, after the last route', () => {
    const { calls, routes, early, written, summaries } = analyse();
    expect(routes.size).toBe(3);
    expect(early).not.toContain(true);
    expect(written).toBe(true);
    expect(summaries).toHaveLength(0);
    for (const c of calls.filter(x => x.script.includes('live-segment-delay'))) expect(c.args).toContain('--skip-agency-summary');
  });
  it('is still built when a route fails', () => {
    const { routes, written } = analyse({ fails: '3' });
    expect([...routes.keys()]).toEqual(['1', '2']);
    expect(written).toBe(true);
  });
  it("when it can't be built, runs its script so the reason lands in the caller's log, and keeps the routes", () => {
    const { routes, written, summaries } = analyse({ stops: false });
    expect(routes.size).toBe(3);
    expect(written).toBe(false);
    expect(summaries.map(s => s.args[0])).toEqual(['kingston']);
  });
  it('reads the timetable that starts latest, whatever order the folders come in', () => {
    const w = work();
    const feed = (name: string, start: string, end: string) => {
      const d = join(w, name);
      mkdirSync(d);
      writeFileSync(join(d, 'calendar.txt'), `service_id,start_date,end_date\na,${start},${end}\n`);
      return d;
    };
    const late = feed('a', '20261201', '20261231'), early = feed('b', '20261101', '20261130');
    expect(newestTimetable(`${late},${early}`)).toBe(late);
    expect(newestTimetable(early)).toBe(early);
  });
});
