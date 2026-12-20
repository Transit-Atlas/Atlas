import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { saveBuildStats, savedBuildStats } from '../build-stats';
import { BUILD_STATS_RUN_HOURS, JOB_LABEL, jobPlist } from '../../scripts/ops/save-build-stats';
import { BUILD_STATS_COPY, BUILD_STATS_EVERY_HOURS, buildStatsStale } from '../../shared/buildStats';

// CIV-6006 (Ryan's page read "Build stats can't be read: the local API isn't running"): a scheduled job on this Mac saves the figures
// and the page reads the saved file.
const dir = mkdtempSync(join(tmpdir(), 'build-stats-'));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the Build stats job (CIV-6006)', () => {
  it('saves the figures with the time they were counted, and the page is given that file', async () => {
    const file = join(dir, 'saved/build-stats.json');
    expect(savedBuildStats(file)).toBeNull();
    const stats = { readAt: '2026-12-15T16:00:00.000Z', days: [] };
    await saveBuildStats(file, async () => stats);
    expect(JSON.parse(savedBuildStats(file)!)).toEqual(stats);
  });
  it('runs on its own from the main checkout, at the lowest priority', () => {
    const plist = jobPlist('/repo', '/home');
    expect(plist).toContain(`<string>${JOB_LABEL}</string>`);
    expect(plist).toContain('<string>/repo/scripts/ops/save-build-stats.ts</string>');
    // CIV-6105: clock times, so a sleeping Mac runs a missed day on waking; an interval counted only time awake.
    expect(plist).not.toContain('StartInterval</key>');
    expect(BUILD_STATS_RUN_HOURS).toHaveLength(24 / BUILD_STATS_EVERY_HOURS);
    for (const h of BUILD_STATS_RUN_HOURS) expect(plist).toContain(`<dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>0</integer></dict>`);
    expect(plist).toContain('<key>RunAtLoad</key><true/>');
  });
  it('the page says so once a daily run was missed', () => {
    const now = Date.parse('2026-12-16T16:00:00Z');
    expect(buildStatsStale('2026-12-15T15:30:00Z', now)).toBe(false); // a normal day between runs
    expect(buildStatsStale('2026-12-15T03:30:00Z', now)).toBe(true);
    expect(buildStatsStale('', now)).toBe(true);
    expect(readFileSync(join(import.meta.dirname, '../../src/pages/BuildStatsPage.tsx'), 'utf8')).toContain('buildStatsStale(data.readAt)');
  });
  it('the page never asks the local API', () => {
    const page = readFileSync(join(import.meta.dirname, '../../src/pages/BuildStatsPage.tsx'), 'utf8');
    expect(page).toContain('useFetchJson(BUILD_STATS_DEV_URL');
    expect(JSON.stringify(BUILD_STATS_COPY)).not.toMatch(/local API/i);
  });
});
