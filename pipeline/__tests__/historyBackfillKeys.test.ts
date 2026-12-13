import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { historyRouteKey } from '../historyRouteKey.js';

describe('history route keys', () => {
  it('v2 falls back short name, then route_id, then long name', () => {
    expect(historyRouteKey({ routeShortName: '', routeId: '', routeLongName: ' Lake Line ' }, { longNameFallback: true })).toBe('Lake Line');
    expect(historyRouteKey({ routeShortName: ' ', routeId: 'r9', routeLongName: 'Lake' }, { longNameFallback: true })).toBe('r9');
  });

  it('no backfill skips a route inline because its short name is blank (they go through backfillRouteKey, which is flag-gated)', () => {
    const dir = resolve(__dirname, '..');
    const offenders: string[] = [];
    for (const file of readdirSync(dir).filter(f => /^backfill-.*\.ts$/.test(f))) {
      readFileSync(resolve(dir, file), 'utf8').split('\n').forEach((line, i) => {
        if (/!\s*\w+(?:\.properties)?\.routeShortName\b/.test(line)) offenders.push(`${file}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('the legacy backfills take their key from backfillRouteKey (flag-gated, default = old skip)', () => {
    // CIV-3683: the CDTA/GCRTA writer and the MBTA/NORTA dry-run snapshots moved into historyBackfillSnapshot.ts, which
    // holds their backfillRouteKey calls now; those scripts only call the shared functions. CIV-4866: CDTA and GCRTA run
    // through the one local-zip backfill (backfill-zip-history.ts).
    const shared = readFileSync(resolve(__dirname, '..', 'historyBackfillSnapshot.ts'), 'utf8');
    expect(shared).toMatch(/backfillRouteKey\(/);
    expect(shared).not.toMatch(/historyRouteKey\(/);
    // CIV-5023: the MBTA/NORTA per-year loop (and its snapshotRoutes call) moved into historyBackfillDryRun.ts; they call runYearlyDryRun.
    const dryRun = readFileSync(resolve(__dirname, '..', 'historyBackfillDryRun.ts'), 'utf8');
    expect(dryRun).toMatch(/snapshotRoutes\(/);
    expect(dryRun).not.toMatch(/historyRouteKey\(/);
    for (const slug of ['mdb', 'zip', 'mbta', 'norta']) {
      const src = readFileSync(resolve(__dirname, '..', `backfill-${slug}-history.ts`), 'utf8');
      expect(src, slug).not.toMatch(/historyRouteKey\(/);
      expect(src, slug).toMatch(slug === 'mdb' ? /backfillRouteKey\(/ : slug === 'zip' ? /writeSnapshot\(|writeBackfillSnapshot\(|snapshotRoutes\(/ : /runYearlyDryRun\(/);
    }
  });
});
