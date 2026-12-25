// CIV-4852's daily rebuild of the live release's MCP files takes 36-54 minutes, so inside the 45-minute deploy job it was
// cancelled three nights running (2026-12-10). It runs in its own job, after the deploy, with its own limits, and its
// failure still files the "Daily MCP files rebuild failed" issue without failing the run.
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync('.github/workflows/vercel-daily-deploy.yml', 'utf8');
const jobText = (name: string) => {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  const next = workflow.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
};
const minutes = (text: string) => Number(text.match(/\n {4}timeout-minutes: (\d+)/)?.[1]);

describe('daily MCP files rebuild (CIV-4852) runs in its own job', () => {
  it('is not in the deploy job', () => {
    expect(jobText('deploy')).not.toContain('releaseMcpFiles.ts --live-release');
  });

  it('runs after the deploy, with room for its usual 36-54 minutes, and never fails the run', () => {
    const job = jobText('mcp-files');
    expect(job).toContain('needs: deploy');
    expect(job).toContain('releaseMcpFiles.ts --live-release');
    expect(minutes(job)).toBeGreaterThanOrEqual(90);
    const step = job.slice(job.indexOf('id: mcpfiles'));
    expect(step).toMatch(/continue-on-error: true/);
    expect(Number(step.match(/timeout-minutes: (\d+)/)?.[1])).toBeLessThan(minutes(job));
    expect(job).toContain('Report a failed MCP files rebuild');
    expect(job).toContain('OUTCOME: ${{ steps.mcpfiles.outcome }}');
    // CIV-7507: a failed date table opens the same issue.
    expect(job).toContain('TABLE: ${{ steps.datetable.outcome }}');
    expect(job).toMatch(/id: datetable/);
  });
});

describe('CIV-7507: the table of what each date runs never holds a release', () => {
  type Step = { name?: string; run?: string; 'continue-on-error'?: boolean; 'timeout-minutes'?: number; env?: Record<string, string> };
  it.each([['vercel-daily-deploy.yml', null], ['refresh-feeds.yml', 'publish-data-release'], ['rebuild-release.yml', 'publish-data-release']])('in %s it is a step of its own, after what it could hold, stopped at its own limit', (file, publish) => {
    const jobs = Object.values((load(readFileSync(`.github/workflows/${file}`, 'utf8')) as { jobs: Record<string, { steps?: Step[] }> }).jobs);
    const steps = jobs.map(j => j.steps ?? []).find(all => all.some(s => s.run?.includes('releaseServiceDates.ts')))!;
    const at = steps.findIndex(s => s.run?.includes('releaseServiceDates.ts')), table = steps[at];
    expect(table['continue-on-error']).toBe(true);
    // Its own time runs out first, so what it has made is sent; the step's limit is for a run that hangs.
    expect(table['timeout-minutes']).toBeGreaterThan(Number(table.run!.match(/--minutes (\d+)/)![1]));
    expect(steps.findIndex(s => s.run?.includes('releaseMcpFiles.ts') && !s.run.includes('--dry-run'))).toBeLessThan(at);
    if (publish) expect(steps.findIndex(s => s.run?.includes(publish))).toBeLessThan(at);
    expect(table.env!.R2_ARCHIVE_BUCKET_NAME).toBeTruthy();
    // The step a release does wait for can't read the archive at all.
    for (const s of steps.filter(x => x.run?.includes('releaseMcpFiles.ts'))) expect(s.env?.R2_ARCHIVE_BUCKET_NAME).toBeUndefined();
  });
});
