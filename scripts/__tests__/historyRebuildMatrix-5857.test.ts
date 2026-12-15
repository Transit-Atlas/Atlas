import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

const wf = load(readFileSync(join(import.meta.dirname, '../../.github/workflows/history-rebuild.yml'), 'utf8')) as {
  jobs: Record<string, { strategy?: { matrix?: unknown }; concurrency?: { group?: string }; env?: Record<string, string>; steps?: { env?: Record<string, string> }[]; needs?: string }>;
};
const secretsOf = (job: (typeof wf.jobs)[string]) => JSON.stringify([job.env ?? {}, ...(job.steps ?? []).map(s => s.env ?? {})]).match(/secrets\.[A-Z0-9_]+/g) ?? [];
const WRITE_KEYS = ['secrets.R2_ACCESS_KEY_ID', 'secrets.R2_SECRET_ACCESS_KEY'];

describe('History rebuild: dry runs one runner per agency, write stays one serial job (CIV-5857)', () => {
  it('runs the dry run as a matrix over the plan job\'s agencies, one concurrency group per agency', () => {
    const dry = wf.jobs['dry-run'];
    expect(dry.needs).toBe('plan');
    expect(JSON.stringify(dry.strategy?.matrix)).toContain('needs.plan.outputs.slugs');
    expect(dry.concurrency?.group).toContain('matrix.slug');
  });

  it('keeps write mode one job with no matrix, in the data-release group', () => {
    const write = wf.jobs.write;
    expect(write.strategy).toBeUndefined();
    expect(write.concurrency?.group).toBe('atlas-data-release');
  });

  it('never gives a matrix job (or the plan job) a write-capable key', () => {
    for (const [name, job] of Object.entries(wf.jobs)) {
      if (!job.strategy?.matrix && name !== 'plan') continue;
      const secrets = secretsOf(job);
      for (const key of WRITE_KEYS) expect(secrets, `${name} holds ${key}`).not.toContain(key);
    }
    expect(secretsOf(wf.jobs.plan)).toEqual([]);
    expect(secretsOf(wf.jobs['dry-run'])).toContain('secrets.R2_RO_ACCESS_KEY_ID');
  });
});
