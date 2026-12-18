import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';

/**
 * CIV-5570 guard: the change record must never fail or slow a publish, and must skip (with a warning) without its token.
 * Reads the workflows as text; scripts/ops/guard-tests.txt lists it.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
type Step = { id?: string; name?: string; if?: string | boolean; uses?: string; run?: string; 'continue-on-error'?: boolean; 'timeout-minutes'?: number };
type Workflow = { jobs: Record<string, { 'continue-on-error'?: boolean; 'timeout-minutes'?: number; steps: Step[] }> };
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const workflow = (file: string) => load(read(`.github/workflows/${file}`)) as Workflow;
const ACTION = './.github/actions/change-record';
const TOKEN = 'secrets.ATLAS_INTERNAL_RECORDS_TOKEN';

describe('the change record step after every publish path (CIV-5570)', () => {
  for (const [file, job, condition] of [
    ['refresh-feeds.yml', 'refresh', "env.MODE == 'write'"],
    ['rebuild-release.yml', 'publish', "inputs.start_at != 'promote'"],
    ['publish-built-release.yml', 'publish', ''],
    ['publish-pending-release.yml', 'publish', "steps.restore.outputs.stale != 'true'"],
  ] as const) {
    it(`${file}: after publish-data-release, publish path only, never fails or slows the publish`, () => {
      const steps = Object.values(workflow(file).jobs).flatMap(j => j.steps);
      const publish = steps.findIndex(s => /npm run publish-data-release/.test(s.run ?? ''));
      const record = steps.findIndex(s => s.uses === ACTION);
      expect(publish).toBeGreaterThan(-1);
      expect(record).toBeGreaterThan(publish);
      const step = steps[record];
      expect(step['continue-on-error']).toBe(true);
      expect(step['timeout-minutes']).toBeGreaterThan(0);
      expect(step['timeout-minutes']).toBeLessThanOrEqual(10);
      expect(String(step.if === undefined ? '' : step.if)).toContain(condition);
      expect(String(step.if)).not.toMatch(/always\(\)|failure\(\)/); // runs only after the publish succeeded
      expect(JSON.stringify(step)).toContain(TOKEN);
      // It reads the releases through R2 (the public address answers GitHub's machines 403), with the read-only keys.
      expect((step as { with?: Record<string, string> }).with).toMatchObject({
        'r2-account-id': '${{ secrets.R2_ACCOUNT_ID }}', 'r2-bucket-name': '${{ secrets.R2_BUCKET_NAME }}',
        'r2-read-key-id': '${{ secrets.R2_RO_ACCESS_KEY_ID }}', 'r2-read-secret': '${{ secrets.R2_RO_SECRET_ACCESS_KEY }}',
      });
      expect(job).toBeTruthy();
    });
  }

  for (const [file] of [
    ['refresh-feeds.yml'], ['rebuild-release.yml'], ['publish-built-release.yml'], ['publish-pending-release.yml'],
  ] as const) {
    it(`${file}: an end-of-publish step fails the run when the record or the agency pages merge failed, after the publish completed`, () => {
      const steps = Object.values(workflow(file).jobs).flatMap(j => j.steps);
      const record = steps.findIndex(s => s.id === 'change-record');
      const merge = steps.findIndex(s => s.id === 'agency-pages-merge');
      const end = steps.findIndex(s => s.name === 'Fail when the change record or agency pages merge failed');
      expect(record).toBeGreaterThan(-1);
      expect(merge).toBeGreaterThan(record);
      // Neither soft step blocks what follows it; the end step is what turns the run red.
      expect(steps[merge]['continue-on-error']).toBe(true);
      expect(end).toBeGreaterThan(merge);
      expect(steps[end]['continue-on-error']).toBeFalsy();
      expect(String(steps[end].if)).toContain("steps.change-record.outcome == 'failure'");
      expect(String(steps[end].if)).toContain("steps.agency-pages-merge.outcome == 'failure'");
      expect(String(steps[end].if)).toContain("steps.change-record.outcome == 'cancelled'"); // a timed-out record step
      expect(String(steps[end].if)).toContain("steps.agency-pages-merge.outcome == 'cancelled'");
      expect(steps[end].run).toContain('exit "$failed"');
    });
  }

  it('the action warns and skips without the token: every step after the check waits on it', () => {
    const action = load(read('.github/actions/change-record/action.yml')) as { runs: { steps: Step[] } };
    const [check, ...rest] = action.runs.steps;
    expect(check.run).toContain('::warning::');
    expect(check.run).toContain('have=false');
    for (const step of rest.filter(s => s.name !== 'Remove the Atlas-Internal checkout')) {
      expect(String(step.if), step.name ?? step.uses).toContain("steps.token.outputs.have == 'true'");
    }
  });

  it('the action writes only to Atlas-Internal records/changes and only reads R2', () => {
    const text = read('.github/actions/change-record/action.yml');
    expect(text).toContain('records/changes/$year/$id.json');
    expect(text).not.toMatch(/secrets\.R2_(?!RO_)|publish-data-release|refresh-release/);
    expect(read('scripts/records/change-record.ts')).not.toMatch(/r2Put|r2Delete/);
  });

  it('a record that wasn\'t saved shows as an error on the run, though the publish step itself stays green', () => {
    const action = load(read('.github/actions/change-record/action.yml')) as { runs: { steps: Step[] } };
    expect(action.runs.steps.find(s => String(s.if).startsWith('failure()'))?.run).toContain('::error');
    expect(action.runs.steps.find(s => s.name === 'Write the change record')?.run).toContain('--from-r2');
  });
});

describe('the weekly roll-up workflow (CIV-5570)', () => {
  const wf = workflow('change-record-weekly.yml');
  const job = wf.jobs.rollup;

  it('runs Monday morning Toronto, and a roll-up that was not committed fails the run', () => {
    // CIV-6370: the Cloudflare cron starts it (timedJobs.ts); 07:05-09:05 Toronto in winter and summer.
    expect(TIMED_JOBS.find(j => j.workflow === 'change-record-weekly.yml')).toMatchObject({ weekday: 1, hours: [expect.toSatisfy((h: number) => h >= 11 && h <= 13)] });
    expect(job['continue-on-error']).toBeFalsy();
    expect(job['timeout-minutes']).toBeLessThanOrEqual(30);
  });

  it('warns and skips without the token; every later step waits on it, and every step but the last is continue-on-error', () => {
    const [check, ...rest] = job.steps;
    expect(check.run).toContain('::warning::');
    expect(check.run).toContain('have=false');
    expect(rest.length).toBeGreaterThan(3);
    for (const step of rest) {
      expect(String(step.if), step.name ?? step.uses).toContain("steps.token.outputs.have == 'true'");
    }
    for (const step of rest.slice(0, -1)) {
      expect(step['continue-on-error'], step.name ?? step.uses).toBe(true);
    }
    expect(rest[rest.length - 1].name).toBe('Commit the roll-up to Atlas-Internal');
    expect(rest[rest.length - 1]['continue-on-error']).toBeFalsy();
  });

  it('commits to records/changes/weekly with the same token', () => {
    expect(JSON.stringify(wf)).toContain(TOKEN);
    expect(read('.github/workflows/change-record-weekly.yml')).toContain('records/changes/weekly/$label.json');
  });
});
