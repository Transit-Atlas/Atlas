// CIV-4852's daily rebuild of the live release's MCP files takes 36-54 minutes, so inside the 45-minute deploy job it was
// cancelled three nights running (2026-12-10). It runs in its own job, after the deploy, with its own limits, and its
// failure still files the "Daily MCP files rebuild failed" issue without failing the run.
import { readFileSync } from 'node:fs';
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
    // CIV-7507: without the archive's name the job makes no table of what each date runs, and every "now" answer says Atlas can't tell.
    expect(step).toContain('R2_ARCHIVE_BUCKET_NAME: ${{ secrets.R2_ARCHIVE_BUCKET_NAME }}');
    expect(job).toContain('Report a failed MCP files rebuild');
    expect(job).toContain('OUTCOME: ${{ steps.mcpfiles.outcome }}');
  });
});
