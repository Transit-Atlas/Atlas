import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');

describe('an unread version opens the failure issue without holding the waiting map release (CIV-7868)', () => {
  const jobs = (load(workflow('vercel-daily-deploy.yml')) as { jobs: Record<string, { outputs?: Record<string, string>; steps?: Array<{ name?: string; env?: Record<string, string>; run?: string }> }> }).jobs;
  const steps = Object.values(jobs).flatMap(j => j.steps ?? []);
  const report = steps.find(s => s.name === 'Report a failed daily deploy')!;
  /** The report step as the workflow has it, with a stand-in `gh` that prints what it was asked to do. */
  const run = (env: Record<string, string>, open = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'report-'));
    try {
      writeFileSync(join(dir, 'gh'), `#!/bin/bash\ncase "$1 $2" in "issue list") echo "${open}";; api*) echo "$FAILED_STEPS";; *) echo "$@";; esac\n`, { mode: 0o755 });
      return spawnSync('bash', ['-ec', report.run!], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, JOB_STATUS: 'success', BETA_OUTCOME: 'success', ONDEMAND_OUTCOME: 'success', VERSION_UNREAD: 'false', RUN_URL: 'https://example.test/run', FAILED_STEPS: '', ...env } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  it('no step fails the run over it, so it ends green, which is what the waiting release needs', () => {
    expect(steps.filter(s => /version_unread/.test(JSON.stringify(s))).map(s => s.name)).toEqual(['Deploy the MCP Worker', 'Report a failed daily deploy']);
    expect(jobs.deploy.outputs!.version_unread).toBe("${{ steps.mcpdeploy.outcome == 'success' && steps.mcpdeploy.outputs.version_unread }}");
    expect(report.env!.VERSION_UNREAD).toBe('${{ needs.deploy.outputs.version_unread }}');
    expect(workflow('publish-pending-release.yml')).toContain("github.event.workflow_run.conclusion == 'success'");
  });
  it('the issue opens and names it, stays open while it lasts, and closes once it is read', () => {
    expect(run({ VERSION_UNREAD: 'true' }).stdout).toMatch(/^issue create --title Daily deploy failed[\s\S]*Read the live MCP's version/);
    expect(run({ VERSION_UNREAD: 'true' }, '7').stdout).toMatch(/^issue comment 7 [\s\S]*Read the live MCP's version/);
    expect(run({}, '7').stdout).toMatch(/^issue close 7 /);
    expect(run({}).stdout).toBe('');
  });
  it('a real failure is still named, alone or beside it', () => {
    const both = run({ JOB_STATUS: 'failure', VERSION_UNREAD: 'true', FAILED_STEPS: '- Smoke check the live MCP' }).stdout;
    expect(both).toContain('- Smoke check the live MCP');
    expect(both).toContain("- Read the live MCP's version");
    expect(run({ JOB_STATUS: 'failure', FAILED_STEPS: '- Smoke check the live MCP' }).stdout).not.toContain("Read the live MCP's version");
  });
});
