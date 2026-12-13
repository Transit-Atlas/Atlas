import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

/**
 * Dry run 48949316251: on the Ubuntu 26.04 runner, packages.microsoft.com answered 403 and `apt-get update` failed the
 * run before tippecanoe was installed. Atlas installs nothing from that source, so every workflow step that runs
 * `apt-get update` removes it first. The step stays inline (not a local action) because a dry run's base side checks
 * out older code that would not have the action.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const WORKFLOWS = join(ROOT, '.github/workflows');
const SKIP = /grep -l -s 'packages\.microsoft\.com' \/etc\/apt\/sources\.list\.d\/\* \| xargs -r sudo rm -f/;

type Step = { name?: string; run?: string };
const aptSteps = readdirSync(WORKFLOWS).filter(f => f.endsWith('.yml')).flatMap(file => {
  const doc = load(readFileSync(join(WORKFLOWS, file), 'utf8')) as { jobs?: Record<string, { steps?: Step[] }> };
  return Object.entries(doc.jobs ?? {}).flatMap(([job, j]) =>
    (j.steps ?? []).filter(s => /apt-get\s+update/.test(s.run ?? '')).map(s => ({ where: `${file} ${job} "${s.name ?? ''}"`, run: s.run! })),
  );
});

describe('apt steps skip the Microsoft package source', () => {
  it('finds the apt steps', () => {
    expect(aptSteps.length).toBeGreaterThanOrEqual(4);
  });

  it.each(aptSteps.map(s => [s.where, s.run] as const))('%s removes it before apt-get update', (_where, run) => {
    const skip = run.search(SKIP);
    expect(skip).toBeGreaterThanOrEqual(0);
    expect(skip).toBeLessThan(run.search(/apt-get\s+update/));
  });
});
