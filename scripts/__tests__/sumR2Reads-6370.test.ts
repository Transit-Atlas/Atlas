/**
 * CIV-6370 (Ryan, 2026-12-18: "The fuck how is my Cloudflare bill $40+$"): 18.0M of the bill's 18.9M R2 reads were Live
 * recordings. Every Live fetch counts its reads by kind and a refresh prints the run's total, counts only (#1811).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sumR2Reads } from '../ci/sum-r2-reads';
import { archiveGetsText } from '../../shared/liveArchiveDay';

const ROOT = join(import.meta.dirname, '../..');

describe("a Live refresh counts its R2 reads (CIV-6370)", () => {
  it('sums every fetch of the run', () => {
    const { gets, fetches } = sumR2Reads('{"packs":24,"noPack":1,"packErrors":0,"singles":120,"v1":0,"lists":1}\n\n{"packs":360,"noPack":0,"packErrors":2,"singles":240,"v1":3}\n');
    expect(fetches).toBe(2);
    expect(gets).toEqual({ dayFiles: 0, packs: 384, noPack: 1, packErrors: 2, singles: 360, v1: 3, lists: 1 });
    expect(archiveGetsText(gets)).toBe('747 (0 day files, 384 hour packs, 1 hours without one, 2 pack errors, 360 single snapshots, 3 old-layout snapshots), 1 folder listings');
  });
  it('an empty or missing log is no reads', () => {
    expect(sumR2Reads('')).toEqual({ gets: { dayFiles: 0, packs: 0, noPack: 0, packErrors: 0, singles: 0, v1: 0, lists: 0 }, fetches: 0 });
  });
  it('both Live refreshes log every fetch and print the total', () => {
    for (const f of ['studio-live-refresh.yml', 'live-report-refresh.yml']) {
      const wf = readFileSync(join(ROOT, '.github/workflows', f), 'utf8');
      expect(wf, f).toContain('LIVE_R2_READS_LOG: /tmp/live-r2-reads.jsonl');
      expect(wf, f).toContain('npx tsx scripts/ci/sum-r2-reads.ts "$LIVE_R2_READS_LOG"');
    }
    expect(readFileSync(join(ROOT, 'scripts/live/live-fetch-archive.ts'), 'utf8')).toContain('appendFileSync(process.env.LIVE_R2_READS_LOG');
  });
});
