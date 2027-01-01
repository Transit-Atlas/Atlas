import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stagingBucketProblem } from '../../pipeline/stagingGuard';
import { BETA_R2_BUCKET } from '../../shared/rules/paths';

// CIV-4640 (Ryan picked 1 on CIV-4639: "add the step to the daily automatic update"): the daily deploy publishes the
// on-demand zones' beta release, to the staging bucket only, so a new zone needs no hand publish.
const root = join(import.meta.dirname, '../..');
const wf = readFileSync(join(root, '.github/workflows/vercel-daily-deploy.yml'), 'utf8');
const step = wf.slice(wf.indexOf('- name: Publish the on-demand zones'), wf.indexOf('- name: Stay running while Vercel'));

describe('the daily deploy publishes on-demand zones to beta (CIV-4640)', () => {
  it('has the step, before the wait, skipped on a check-only run', () => {
    expect(step.length).toBeGreaterThan(0);
    expect(step).toMatch(/if: .*!inputs\.check_only/);
    expect(step).toContain('continue-on-error: true');
  });

  it('runs the beta write only: never --audience public or --promote', () => {
    expect(step).toContain('npm run -s publish-on-demand -- --write');
    expect(step).not.toMatch(/--audience|--promote/);
  });

  it('names the beta bucket from the shared value, never a typed copy, and the guard accepts it', () => {
    expect(step).toContain('m.BETA_R2_BUCKET');
    expect(step).not.toContain(BETA_R2_BUCKET);
    expect(stagingBucketProblem(BETA_R2_BUCKET, 'staging')).toBeNull();
  });

  it('is judged by its own outcome in the daily deploy failure reporter', () => {
    expect(step).toContain('id: ondemand');
    expect(wf).toContain('ONDEMAND_OUTCOME: ${{ needs.deploy.outputs.ondemand }}');
    expect(wf).toContain('      ondemand: ${{ steps.ondemand.outcome }}\n');
    const reporter = wf.slice(wf.indexOf('- name: Report a failed daily deploy'));
    expect(reporter).toContain('[ "$ONDEMAND_OUTCOME" = "failure" ]');
    expect(reporter).toContain('[ "$JOB_STATUS" = "success" ] && [ -z "$soft_failed" ]');
  });

  it('removes the written env file whether the publish works or fails', () => {
    expect(step.match(/rm -f \.env\.staging/g)?.length).toBe(2);
  });
});
