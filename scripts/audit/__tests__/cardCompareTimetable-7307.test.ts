import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipContentKey } from '../../../pipeline/feedPeek';

/**
 * CIV-7307: card-compare's --timetable and --change-data, run as the script itself on made-up files. Everything it would
 * download is already in --data, so it asks the network for nothing. The made-up agency goes by barrie's slug only for the
 * settings file the script reads; route 1 boards at stop B every 10 minutes on weekdays from 6 to 9.
 */
const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const SLUG = 'barrie';
const dir = mkdtempSync(join(tmpdir(), 'civ-7307-compare-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const time = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;

let feed = '';
beforeAll(async () => {
  const z = new JSZip();
  const trips = Array.from({ length: 18 }, (_, i) => 360 + i * 10);
  z.file('routes.txt', 'route_id,route_short_name,route_long_name\nr1,1,Main\n');
  z.file('stops.txt', 'stop_id,stop_name\nA,Depot\nB,Middle\nC,Harbour\n');
  z.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20261231\n');
  z.file('trips.txt', `route_id,service_id,trip_id,direction_id,trip_headsign\n${trips.map(t => `r1,wk,t${t},0,Harbour`).join('\n')}\n`);
  z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.flatMap(t => ['A', 'B', 'C'].map((s, i) => `t${t},${time(t - 5 + i * 5)},${time(t - 5 + i * 5)},${s},${i + 1}`)).join('\n')}\n`);
  const zip = await z.generateAsync({ type: 'nodebuffer' });
  feed = zipContentKey(zip);
  mkdirSync(join(dir, 'zips'));
  writeFileSync(join(dir, 'zips', `${SLUG}.zip`), zip);
});

const routeFile = (every: number) => JSON.stringify({ type: 'FeatureCollection', builtFrom: { feed }, features: [{
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
  properties: {
    routeId: 'r1', routeShortName: '1', directionId: 0, day: 'Weekday', headsign: 'Harbour', routeType: 3, tier: '10', headway: every,
    headwayByPeriod: { amPeak: every }, directionFilterHeadwayByPeriod: { amPeak: every }, routeFilterHeadwayByPeriod: { amPeak: every },
    headwayByPeriodSustained: { amPeak: true }, periodCoverageHeadway: { amPeak: every }, departuresByHour: { 6: 6, 7: 6, 8: 6 },
    stretchPeriodHeadway: { amPeak: every }, stretchPeriodSustained: { amPeak: true }, stretchRole: 'main', stretchCovers: ['main'],
    stretchMeta: { main: { refStop: 'B', stops: 3, trips: 18, period: { amPeak: every } }, tails: [] },
  },
}] });

/** One run of the script: the build before says `before`, the rebuilt files say `after`. */
function compare(name: string, before: number, after: number, { edgesAfter = true, base = ROOT } = {}) {
  const data = join(dir, name, 'data'), change = join(dir, name, 'change'), out = join(dir, name, 'out');
  for (const folder of [data, change]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(data, 'release.json'), JSON.stringify({ releaseId: 'made-up', agencyPrefix: 'made-up', generatedAt: '2026-06-01T00:00:00Z' }));
  writeFileSync(join(data, `${SLUG}.json`), routeFile(before));
  writeFileSync(join(data, `${SLUG}-stop-edges.json`), '{}');
  writeFileSync(join(data, `${SLUG}-timetable.json`), '{}');
  writeFileSync(join(change, `${SLUG}.json`), routeFile(after));
  if (edgesAfter) writeFileSync(join(change, `${SLUG}-stop-edges.json`), '{}');
  const run = spawnSync(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'scripts/audit/card-compare.ts'),
    `--base-src=${base}`, `--change-data=${change}`, `--data=${data}`, `--out=${out}`, `--agencies=${SLUG}`, `--timetable=${join(dir, 'zips')}`], { cwd: ROOT, encoding: 'utf8' });
  const read = (file: string) => { try { return readFileSync(join(out, file), 'utf8'); } catch { return `no ${file}: ${run.stderr}`; } };
  return { status: run.status, report: read('report.md'), timetable: read('timetable.md') };
}

describe('card-compare --timetable', { timeout: 180_000 }, () => {
  it('fails on a planted wrong line in the rebuilt files, and lists it', () => {
    const run = compare('planted', 10, 30);
    expect(run.timetable).toContain('## Further from the timetable');
    expect(run.timetable).toContain('every 10 min | every 30 min');
    expect(run.status).toBe(1);
  });

  it('passes a line put right', () => {
    const run = compare('repaired', 30, 10);
    expect(run.timetable).toContain('1 closer, 0 the same, 0 further');
    expect(run.status).toBe(0);
  });

  it('fails a run that judged nothing', () => {
    const run = compare('nothing', 10, 10);
    expect(run.timetable).toContain('Nothing was judged');
    expect(run.status).toBe(1);
  });

  // An older version's own reader listed fewer stops (CIV-7634), so 21 of Oakville 14's stops read as new lines.
  it("reads the base with this checkout's reader, whatever reader the base has, and clears it after", () => {
    const base = join(dir, 'old-base');
    cpSync(join(ROOT, 'scripts/audit'), join(base, 'scripts/audit'), { recursive: true });
    for (const part of ['mcp', 'shared', 'pipeline', 'src', 'config', 'package.json', 'tsconfig.json']) symlinkSync(join(ROOT, part), join(base, part));
    writeFileSync(join(base, 'scripts/audit/stopCardDiffs.ts'), "throw new Error('the older reader was run');\n");
    const run = compare('old-reader', 30, 10, { base });
    expect(run.report).not.toContain('a side failed');
    expect(run.timetable).toContain('1 closer, 0 the same, 0 further');
    expect(existsSync(join(base, 'tmp')) ? readdirSync(join(base, 'tmp')) : []).toEqual([]);
  });

  // A mistyped base was filled with the reader alone, and every agency then read as "a side failed".
  it('refuses a base that is no checkout', () => {
    const base = join(dir, 'not-there');
    expect(compare('no-base', 30, 10, { base }).report).toContain(`No checkout at ${base}`);
    expect(existsSync(base)).toBe(false);
  });

  it('does not compare an agency whose rebuilt files lack the stop edges the other side has', () => {
    const run = compare('no-edges', 30, 10, { edgesAfter: false });
    expect(run.report).toContain(`${SLUG} (no stop edges in --change-data)`);
    expect(run.status).toBe(1);
  });
});
