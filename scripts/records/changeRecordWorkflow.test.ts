import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * CIV-5570 guard: the change record must never fail or slow a publish, and must skip (with a warning) without its token.
 * Reads the workflows as text; scripts/ops/guard-tests.txt lists it.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
type Step = { name?: string; if?: string | boolean; uses?: string; run?: string; 'continue-on-error'?: boolean; 'timeout-minutes'?: number };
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
      expect(job).toBeTruthy();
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

  it('the action writes only to Atlas-Internal records/changes and never touches R2', () => {
    const text = read('.github/actions/change-record/action.yml');
    expect(text).toContain('records/changes/$year/$id.json');
    expect(text).not.toMatch(/R2_|publish-data-release|refresh-release/);
  });
});

describe('the weekly roll-up workflow (CIV-5570)', () => {
  const wf = workflow('change-record-weekly.yml');
  const job = wf.jobs.rollup;

  it('runs Monday morning Toronto and cannot fail anything else', () => {
    const on = (load(read('.github/workflows/change-record-weekly.yml')) as { on: { schedule: Array<{ cron: string }> } }).on;
    expect(on.schedule[0].cron).toMatch(/^0 (11|12|13) \* \* 1$/); // 07:00-09:00 Toronto in winter and summer
    expect(job['continue-on-error']).toBe(true);
    expect(job['timeout-minutes']).toBeLessThanOrEqual(30);
  });

  it('warns and skips without the token; every later step waits on it and is continue-on-error', () => {
    const [check, ...rest] = job.steps;
    expect(check.run).toContain('::warning::');
    expect(check.run).toContain('have=false');
    expect(rest.length).toBeGreaterThan(3);
    for (const step of rest) {
      expect(String(step.if), step.name ?? step.uses).toContain("steps.token.outputs.have == 'true'");
      expect(step['continue-on-error'], step.name ?? step.uses).toBe(true);
    }
  });

  it('commits to records/changes/weekly with the same token', () => {
    expect(JSON.stringify(wf)).toContain(TOKEN);
    expect(read('.github/workflows/change-record-weekly.yml')).toContain('records/changes/weekly/$label.json');
  });
});
