import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The rebuild script itself, run without --write on a planted feed. No live file, no fare overrides, no uploads.
const put = vi.fn();
vi.mock('../r2.js', async original => ({
  ...await original<typeof import('../r2.js')>(),
  r2Get: async () => null,
  r2Put: put,
}));

vi.mock('../fareOverrides.js', async original => ({
  ...await original<typeof import('../fareOverrides.js')>(),
  loadFareOverrides: async () => ({}),
}));

const SLUG = 'moose-jaw';
const DAYS = 'monday,tuesday,wednesday,thursday,friday,saturday,sunday';

/** Moose Jaw's file (CIV-6258): a Monday to Friday calendar beside a Saturday one, the trips on the services named. */
async function feed(tripServices: string[]): Promise<Buffer> {
  const year = new Date().getFullYear();
  // Never before the end date on record: the rebuild refuses an older file before it reaches this check.
  const recorded = (JSON.parse(readFileSync(`config/agencies/${SLUG}.json`, 'utf8')) as { lastFeedExpiry?: string | null }).lastFeedExpiry ?? '';
  const end = [`${year + 1}1231`, recorded].sort().at(-1);
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\n1,Planted Transit,https://example.com,America/Regina\n');
  zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\n1,1,1,Planted,3\n');
  zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\na,First,50.39,-105.53\nb,Second,50.40,-105.52\nc,Third,50.41,-105.51\n');
  zip.file('calendar.txt', `service_id,${DAYS},start_date,end_date\nweek,1,1,1,1,1,0,0,${year - 1}0101,${end}\nsat,0,0,0,0,0,1,0,${year - 1}0101,${end}\n`);
  zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nline,50.39,-105.53,1\nline,50.40,-105.52,2\nline,50.41,-105.51,3\n');
  const trips: string[] = [], times: string[] = [];
  for (const service of tripServices) {
    for (let i = 0; i < 20; i++) {
      const id = `${service}-${i}`;
      const at = (minute: number) => `${String(7 + Math.floor(i / 2)).padStart(2, '0')}:${String((i % 2) * 30 + minute).padStart(2, '0')}:00`;
      trips.push(`1,${service},${id},Third,0,line`);
      times.push(`${id},${at(0)},${at(0)},a,1`, `${id},${at(5)},${at(5)},b,2`, `${id},${at(10)},${at(10)},c,3`);
    }
  }
  zip.file('trips.txt', `route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n${trips.join('\n')}\n`);
  zip.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${times.join('\n')}\n`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('the rebuild holds a file whose weekday calendar has no trips (CIV-7290)', () => {
  const argv = process.argv;
  const reportPath = resolve('tmp/derived-reprocess/report.json');
  let dir = '';
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rebuild-7290-')); vi.resetModules(); });
  afterEach(() => {
    process.argv = argv;
    process.exitCode = undefined;
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
    rmSync(reportPath, { force: true });
  });

  async function rebuild(tripServices: string[]): Promise<{ status: string; reason?: string }> {
    writeFileSync(join(dir, `${SLUG}.zip`), await feed(tripServices));
    vi.stubEnv('ATLAS_LOCAL_ARCHIVE_DIR', dir);
    process.argv = ['node', 'reprocess-derived-artifacts.ts', '--only-slug', SLUG, '--include-hidden', '--include-unrefreshed'];
    rmSync(reportPath, { force: true });
    await import('../reprocess-derived-artifacts.js');
    return vi.waitFor(() => (JSON.parse(readFileSync(reportPath, 'utf8')) as { agencies: Array<{ slug: string; status: string; reason?: string }> })
      .agencies.find(a => a.slug === SLUG)!, { timeout: 50_000, interval: 100 });
  }

  it('refuses the planted file, and names the weekday service', async () => {
    const row = await rebuild(['sat']);
    expect(row.status).toBe('refused');
    expect(row.reason).toContain('the feed lists weekday service (week) but no trip in it runs on a weekday');
    expect(put).not.toHaveBeenCalled();
  }, 60_000);

  it('passes the same file with weekday trips', async () => {
    const row = await rebuild(['week', 'sat']);
    expect(row).toMatchObject({ status: 'processed' });
    expect(put).not.toHaveBeenCalled();
  }, 60_000);

  it('the refresh makes the same call', () => {
    for (const file of ['pipeline/refresh/refreshAgency.ts', 'pipeline/reprocess-derived-artifacts.ts']) {
      expect(readFileSync(file, 'utf8')).toMatch(/weekdayWithoutTrips: await feedWeekdayServicesWithoutTrips\(/);
    }
  });
});
