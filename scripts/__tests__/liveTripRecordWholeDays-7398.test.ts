/**
 * CIV-7398: a saved day of the trip record is never written again, so a day with routes missing, or one whose buses are still
 * running, must not be built. Each case runs the script's own command line at a set time, with no R2 client.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../shared/liveArchive', () => ({ liveArchiveClient: () => null }));
vi.mock('../../pipeline/loadEnv.js', () => ({}));
// Which days get built is tested with saving on, whatever the switch says today (paused by CIV-7262).
const saving = vi.hoisted(() => ({ on: true }));
vi.mock('../../shared/rules/live', async original => ({ ...await original<object>(), get LIVE_TRIP_RECORD_WRITES() { return saving.on; } }));

const SCRIPT = resolve('scripts/live/live-trip-record.ts');
const argv = process.argv;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'whole-days-')); });
afterEach(() => { saving.on = true; process.argv = argv; vi.useRealTimers(); vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

/** Runs `live-trip-record.ts <args>` as the shell does, at the UTC time given; resolves with what it printed and its exit code. */
async function cli(at: string, args: string[]) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) });
  const printed: string[] = [];
  let code = 0;
  const log = vi.spyOn(console, 'log').mockImplementation((...a) => { printed.push(a.join(' ')); });
  const err = vi.spyOn(console, 'error').mockImplementation((...a) => { printed.push(a.join(' ')); });
  const exit = vi.spyOn(process, 'exit').mockImplementation((c => { code = Number(c); }) as never);
  process.argv = ['node', SCRIPT, ...args];
  vi.resetModules();
  await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href);
  // main() isn't awaited by the import: it always ends by printing.
  await vi.waitFor(() => { if (!printed.some(l => /routes read|^\d{4}-\d{2}-\d{2} (?:\d+|saved)$|no day built|needs --|writes are OFF/.test(l)) && !code) throw new Error('still running'); }, { timeout: 10_000 });
  for (const s of [log, err, exit]) s.mockRestore();
  return { printed, code };
}

const run = (date: string) => ({ date, directionId: 0, tripId: `t-${date}`, vehicleId: 'v1', stops: [{ stopId: 'A', t: 1, delaySec: 0 }] });
function analysed(agency: string, dates: string[], failed = '') {
  mkdirSync(join(dir, 'out'), { recursive: true });
  writeFileSync(join(dir, 'out', `${agency}-1-obs.json`), JSON.stringify({ schema: 2, agency, route: '1', runs: dates.map(run), unmatched: [] }));
  writeFileSync(join(dir, 'failed.txt'), failed);
  return ['build', '--slug', agency, '--obs', join(dir, 'out'), '--out', join(dir, 'trips-out'), '--failed', join(dir, 'failed.txt')];
}
const built = (agency: string) => { const d = join(dir, 'trips-out/trips', agency); return existsSync(d) ? readdirSync(d).sort() : []; };

describe('a day is saved only when every route was analysed', () => {
  it('builds no day when one route failed, and names it', async () => {
    const r = await cli('2026-12-25T13:00:00Z', analysed('ttc', ['2026-12-23', '2026-12-24'], '903\n'));
    expect(built('ttc')).toEqual([]);
    expect(r.code).toBe(1);
    expect(r.printed.join('\n')).toContain('903');
  });
  it('builds the finished days when none failed', async () => {
    const r = await cli('2026-12-25T13:00:00Z', analysed('ttc', ['2026-12-23', '2026-12-24', '2026-12-25']));
    expect(built('ttc')).toEqual(['2026-12-23.json.gz', '2026-12-24.json.gz']);
    expect(r.code).toBe(0);
  });
  it.each(['live-report-refresh.yml', 'live-trip-record.yml'])('%s: a day not recorded opens an issue, then fails the run', f => {
    const yml = readFileSync(`.github/workflows/${f}`, 'utf8');
    const order = ['id: record', '${{ steps.record.outcome }} Record the trips', 'tell-quiet-failures.ts "Live trip record', "steps.record.outcome != 'success' }}\n        run: exit 1"].map(s => yml.indexOf(s));
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });
  it('both jobs hand the build the list the analysis writes', () => {
    expect(readFileSync('scripts/live/live-trip-record.sh', 'utf8')).toContain('--failed "$REVIEW/analyze-failed.txt"');
    expect(readFileSync('.github/workflows/live-report-refresh.yml', 'utf8')).toMatch(/live-trip-record\.ts build --slug ttc .*--failed "\$LIVE_DATA\/review\/analyze-failed\.txt"/);
    expect(readFileSync('scripts/live/live-analyze.sh', 'utf8')).toContain('FAILED="$DATA/review/analyze-failed.txt"\n: > "$FAILED"');
  });
});

describe("a day is saved only once it is over where the agency runs", () => {
  const newest = async (at: string, slug: string) => (await cli(at, ['windows', '--slug', slug])).printed[0].split(' ')[0];
  it('a backfill started at 9 PM in Toronto ends at the day before', async () => {
    expect(await newest('2026-12-26T02:00:00Z', 'ttc')).toBe('2026-12-24');
  });
  it('the day still counts as running until 6 AM the next morning', async () => {
    expect(await newest('2026-12-26T10:30:00Z', 'ttc')).toBe('2026-12-24');
    expect(await newest('2026-12-26T11:30:00Z', 'ttc')).toBe('2026-12-25');
  });
  it("uses the agency's own time zone, not Toronto's", async () => {
    expect(await newest('2026-12-26T13:05:00Z', 'ttc')).toBe('2026-12-25');
    expect(await newest('2026-12-26T13:05:00Z', 'sfmta')).toBe('2026-12-24');
  });
  it('the daily run at 5:05 AM in San Francisco leaves the night still running, even with the next day begun', async () => {
    await cli('2026-12-25T13:05:00Z', analysed('sfmta', ['2026-12-23', '2026-12-24', '2026-12-25']));
    expect(built('sfmta')).toEqual(['2026-12-23.json.gz']);
  });
  it('a through date that is not over yet is not built either', async () => {
    await cli('2026-12-26T02:00:00Z', [...analysed('ttc', ['2026-12-24', '2026-12-25']), '--through', '2026-12-25']);
    expect(built('ttc')).toEqual(['2026-12-24.json.gz']);
  });
});

describe('while saving is paused (CIV-7262)', () => {
  it('the build and the upload both succeed and save nothing, so the pause opens no issue', async () => {
    saving.on = false;
    const b = await cli('2026-12-25T13:00:00Z', analysed('ttc', ['2026-12-23', '2026-12-24']));
    expect([b.code, built('ttc')]).toEqual([0, []]);
    // The 12-agency job uploads in the same run; no write key is set here, so reaching for R2 would throw.
    const u = await cli('2026-12-25T13:00:00Z', ['upload', '--slug', 'ttc', '--from', join(dir, 'trips-out')]);
    expect(u.code).toBe(0);
    expect(u.printed.join('\n')).toContain('nothing written to R2');
  });
});
