/**
 * CIV-5110: a period the new-period backfill (pipeline/backfill-history-v2.ts, as history-backfill.yml runs it, with
 * ATLAS_HISTORY_WEEKEND_PERIODS unset) writes has the same keys as the weekly refresh's yearly sidecar for the same
 * zip and week, top level and per route, with the same Saturday/Sunday per-period detail. Before, the backfill dropped
 * MBTA's weekend p/tp because only the refresh workflow named mbta.
 * Real MBTA route 1 fixture (fixtures/mbta-1-indigenous-peoples-day). Its only weekend-schedule trips are the holiday
 * Monday's Saturday service (hbc46tp6), so the test runs that service every Saturday and Sunday of October to give
 * the week read a real weekend.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { zipDir } from './fixtureZip';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { historyV2InputFor, writeRefreshSidecar } from '../historyRefreshSidecar.js';
import type { HistoryV2Sink } from '../historyV2.js';
import type { HistoryV2Sidecar } from '../../shared/historyV2.js';

// The repo's own tsx, not `npx tsx`, which can reach the npm cache or the network (CIV-2976 T4).
const TSX = resolve(__dirname, '../../node_modules/.bin/tsx');
const ROOT = resolve(__dirname, '../..');
const FIXTURE = join(__dirname, 'fixtures/mbta-1-indigenous-peoples-day');
const STEM = '20261002';

let tmp: string;
let buf: Buffer;
let savedEnv: string | undefined;
let backfilled: HistoryV2Sidecar;
let yearly: HistoryV2Sidecar;

const keysOf = (o: object) => Object.keys(o).sort();

beforeAll(async () => {
  // Both sides read routes as the published map does (CIV-6037: the backfill refuses to run otherwise).
  vi.stubEnv('ATLAS_HEADLINE_FROM_TRUNK', '1');
  savedEnv = process.env.ATLAS_HISTORY_WEEKEND_PERIODS;
  delete process.env.ATLAS_HISTORY_WEEKEND_PERIODS;
  tmp = mkdtempSync(join(tmpdir(), 'backfill-weekend-'));
  const zip = await JSZip.loadAsync(await zipDir(FIXTURE));
  const calendar = await zip.file('calendar.txt')!.async('string');
  const weekend = calendar.replace('BUS20264-hbc46tp6-Saturday-02,0,0,0,0,0,0,0,20261012,20261012', 'BUS20264-hbc46tp6-Saturday-02,0,0,0,0,0,1,1,20261003,20261031');
  if (weekend === calendar) throw new Error('fixture calendar changed: hbc46tp6 row not found');
  zip.file('calendar.txt', weekend);
  buf = await zip.generateAsync({ type: 'nodebuffer' });
  mkdirSync(join(tmp, 'zips'));
  writeFileSync(join(tmp, 'zips', `${STEM}.zip`), buf);
  const env = { ...process.env };
  delete env.ATLAS_HISTORY_WEEKEND_PERIODS;
  execFileSync(TSX, ['pipeline/backfill-history-v2.ts', '--slug', 'mbta', '--zip-dir', join(tmp, 'zips'), '--out-dir', join(tmp, 'out')], { cwd: ROOT, encoding: 'utf8', env });
  const dir = join(tmp, 'out/history-v2/mbta');
  const [file] = execFileSync('ls', [dir], { encoding: 'utf8' }).trim().split('\n');
  backfilled = JSON.parse(readFileSync(join(dir, file), 'utf8'));

  // The yearly sidecar: the refresh's writer on the same zip, read at the week the backfill read.
  const agency = JSON.parse(readFileSync(join(ROOT, 'config/agencies/mbta.json'), 'utf8'));
  const processed = await processAgencyFeeds(buf, [], { ...agency, supplementalFeedUrls: [] }, { serviceAnchor: backfilled.refDateQuality!.weekStart! });
  const objects = new Map<string, string>();
  const sink: HistoryV2Sink = { async put(key, body) { objects.set(key, body); return 'written'; } };
  await writeRefreshSidecar('mbta', backfilled.periodKey, JSON.parse(processed.geojson).features, historyV2InputFor(processed, buf, [], agency), { sink, peek: async k => objects.get(k) ?? null });
  yearly = JSON.parse(objects.get(`history-v2/mbta/${backfilled.periodKey}.json`)!);
}, 240_000);

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
  if (savedEnv !== undefined) process.env.ATLAS_HISTORY_WEEKEND_PERIODS = savedEnv;
});

describe('backfilled and yearly History sidecars match (CIV-5110)', () => {
  it('read the same week', () => {
    expect(backfilled.refDate).toBe(yearly.refDate);
  });

  it('have the same top-level keys and the same routes', () => {
    expect(keysOf(backfilled)).toEqual(keysOf(yearly));
    expect(keysOf(backfilled.routes)).toEqual(keysOf(yearly.routes));
    expect(Object.keys(backfilled.routes).length).toBeGreaterThan(0);
  });

  it('have the same keys per route, and per day', () => {
    for (const [key, route] of Object.entries(backfilled.routes)) {
      const y = yearly.routes[key];
      expect(keysOf(route), key).toEqual(keysOf(y));
      for (const day of ['rep', 'sat', 'sun'] as const) {
        if (route[day] || y[day]) expect(keysOf(route[day] ?? {}), `${key} ${day}`).toEqual(keysOf(y[day] ?? {}));
      }
    }
  });

  it('carry the Saturday and Sunday per-period detail, equal to the yearly one', () => {
    const r1 = backfilled.routes['1'] ?? Object.values(backfilled.routes)[0];
    const y1 = yearly.routes['1'] ?? Object.values(yearly.routes)[0];
    for (const day of ['sat', 'sun'] as const) {
      const d = r1[day] as { p?: Record<string, number> } | undefined;
      expect(d?.p, day).toBeDefined();
      expect(Object.keys(d!.p!).length, day).toBeGreaterThan(0);
      expect(r1[day], day).toEqual(y1[day]);
    }
    expect(backfilled.routes).toEqual(yearly.routes);
  });
});
