/**
 * CIV-5681: Studio Live kept TTC on a thin week (2026-12-14) and the public log said only "1 too few good days this week";
 * the private log, which named it with its counts, was never kept. The public log now gives each thin-week agency's good
 * days and each failure's stage (no names), and publish runs keep the private log with their run in the private bucket.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { failedStageWord, keptCountsLine, withoutSecrets } from '../studioLiveRun';

describe('Studio Live public counts for kept and failed agencies (CIV-5681)', () => {
  it('gives the good days and failure stages without names', () => {
    expect(keptCountsLine(['3/7'], new Map([['fetch', 1], ['analysis', 1]]))).toBe("Studio Live: thin-week agencies' good days (this week/last week; bar 4): 3/7; failures by stage: analysis 1, fetch 1.");
    expect(keptCountsLine([], new Map())).toBe("Studio Live: thin-week agencies' good days (this week/last week; bar 4): none; failures by stage: none.");
  });
  it('a stage word keeps only the text before any detail', () => {
    expect(failedStageWord('fetch')).toBe('fetch');
    expect(failedStageWord('gtfs: ttc-something failed')).toBe('gtfs');
    expect(failedStageWord('')).toBe('analysis');
  });
  it('the build prints the line, and a publish run keeps the private log with its run', () => {
    const src = readFileSync('scripts/studio/studio-live-cloud.ts', 'utf8');
    expect(src).toContain('console.log(keptCountsLine(keptGoodDays, failedStages));');
    expect(src).toContain('Key: `${studioLiveRunPrefix(runId)}private.log`');
    expect(src).toMatch(/if \(!dryRun\) \{\n {2}try \{\n {4}await s3\.send\(new PutObjectCommand\(\{ Bucket: PRIVATE, Key: `\$\{studioLiveRunPrefix\(runId\)\}private\.log`, Body: withoutSecrets/);
  });
});

describe('the kept private log holds no secrets (CIV-5681)', () => {
  it('takes out secret env values and URL keys, and keeps names and stacks', () => {
    const env = { R2_SECRET_ACCESS_KEY: 'abcdefgh12345678', MUNI_511_API_KEY: 'zzzz9999yyyy', PATH: '/usr/bin:/bin/longpath', SHORT_KEY: 'abc' };
    const log = 'ttc: failed: fetch\nGET https://api.511.org/Transit/VehiclePositions?agency=SF&api_key=zzzz9999yyyy failed\nsecret abcdefgh12345678 in a stack\nat /usr/bin:/bin/longpath\n?token=t0k3nvalue&x=1';
    const out = withoutSecrets(log, env);
    expect(out).not.toContain('zzzz9999yyyy');
    expect(out).not.toContain('abcdefgh12345678');
    expect(out).not.toContain('t0k3nvalue');
    expect(out).toContain('ttc: failed: fetch');
    expect(out).toContain('/usr/bin:/bin/longpath');
    expect(out).toContain('api_key=[redacted]');
  });
  it('the build saves the log through it', () => {
    expect(readFileSync('scripts/studio/studio-live-cloud.ts', 'utf8')).toContain("Body: withoutSecrets(readFileSync(log, 'utf8'), process.env),");
  });
});
