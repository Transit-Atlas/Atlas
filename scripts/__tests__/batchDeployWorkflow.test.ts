import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5857: a green Batch check whose commit is on main starts the daily deploy the same hour (the Cloudflare cron
// stays the backstop). Batch check runs on a batch/<sha> tag before main holds the commit, and its head_branch is
// that tag, so "on main" is proven by compare ancestry in the batch-guard job, never by branch name; and the deploy
// skips while a Feeds refresh is running, so a refresh mid-publish never has its pending release promoted under it.
const wf = readFileSync('.github/workflows/vercel-daily-deploy.yml', 'utf8');
const code = wf.split('\n').filter(line => !line.trim().startsWith('#')).join('\n');

describe('deploy on Batch check pass (CIV-5857)', () => {
  it('is triggered by Batch check completing, by its exact workflow name', () => {
    expect(code).toMatch(/workflow_run:\n\s+workflows: \["Batch check: full suite before a main push"\]\n\s+types: \[completed\]/);
    expect(code).toMatch(/^\s+workflow_dispatch:/m);
    expect(code).not.toMatch(/^\s+schedule:/m);
  });

  it('acts only on a successful Batch check whose commit is on main', () => {
    expect(code).toContain("github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success'");
    expect(code).toContain('compare/$HEAD_SHA...main');
    expect(code).toContain('ahead|identical');
    expect(code).not.toContain("workflow_run.head_branch == 'main'");
  });

  it('skips while a Feeds refresh is running, and waits briefly for main to land the commit', () => {
    expect(code).toContain('gh run list --workflow refresh-feeds.yml --status in_progress');
    expect(code).toContain('seq 1 10');
    expect(code).toContain('sleep 30');
  });

  it('deploys on the guard go, and always deploys when dispatched (cron or hand run)', () => {
    expect(code).toMatch(/needs: batch-guard\n\s+if: \$\{\{ always\(\) && \(github\.event_name != 'workflow_run' \|\| needs\.batch-guard\.outputs\.go == 'true'\) \}\}/);
  });

  it('names the repository for gh in batch-guard, which has no checkout (else every gh run list errors and it never deploys)', () => {
    const guard = code.slice(code.indexOf('  batch-guard:'), code.indexOf('  deploy:'));
    expect(guard).not.toContain('actions/checkout');
    expect(guard).toContain('GH_REPO: ${{ github.repository }}');
  });

  it("gives a batch run its own concurrency group, so it never replaces the cron's waiting run, and skips while another deploy is active", () => {
    expect(code).toContain("group: ${{ github.event_name == 'workflow_run' && format('vercel-batch-deploy-{0}', github.run_id) || 'vercel-daily-deploy' }}");
    expect(code).toContain('gh run list --workflow vercel-daily-deploy.yml');
    expect(code).toMatch(/elif deploy_active; then/);
  });

  it('publishes a pending data release only after a dispatched daily deploy, never a batch-triggered run', () => {
    const pub = readFileSync('.github/workflows/publish-pending-release.yml', 'utf8');
    expect(pub).toContain("(github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'workflow_dispatch')");
  });
});
