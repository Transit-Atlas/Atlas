import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * CIV-7887: a map update runs the tests with its own settings, and one of them (ATLAS_RELEASE_READS, CIV-7818) failed five tests that pass
 * everywhere else, so no update could start. Reads the workflows as text; scripts/ops/guard-tests.txt lists it.
 */
const DIR = join(new URL('../..', import.meta.url).pathname, '.github/workflows');
type Env = Record<string, unknown>;
type Workflow = { env?: Env; jobs?: Record<string, { env?: Env; steps?: Array<{ run?: string; env?: Env }> }> };

/** Settings the tests may see from the job that runs them, each with why. */
const SAFE: Record<string, string> = {
  ATLAS_INTERNAL_DIR: 'meant for the tests: where the Atlas-Internal checkout is, or an empty folder without one (ci.yml)',
};

/** The ATLAS_ settings each step that runs the tests is given by its workflow, its job or an earlier step, leaving out those the step blanks itself. */
function given(yml: Workflow): string[] {
  return Object.values(yml.jobs ?? {}).flatMap(job => {
    const steps = job.steps ?? [];
    return steps.flatMap((step, i) => {
      if (!/\bnpm (run )?test\b|\bvitest run\b/.test(step.run ?? '')) return [];
      const written = steps.slice(0, i).flatMap(s => [...(s.run ?? '').matchAll(/\b(ATLAS_\w+)=[^\n]*GITHUB_ENV/g)].map(m => m[1]));
      return [...Object.keys({ ...yml.env, ...job.env }), ...written].filter(name => name.startsWith('ATLAS_') && step.env?.[name] !== '');
    });
  });
}

describe('the tests that run inside a workflow (CIV-7887)', () => {
  const files = readdirSync(DIR).filter(f => f.endsWith('.yml')).map(file => ({ file, yml: load(readFileSync(join(DIR, file), 'utf8')) as Workflow }));

  it('never see one of its settings: vitest.config.ts blanks it, or SAFE says why it may stay', () => {
    const seen = files.flatMap(({ file, yml }) => given(yml).filter(name => process.env[name] !== '' && !(name in SAFE)).map(name => `${file}: ${name}`));
    expect(seen).toEqual([]);
  });

  it('are found in the workflows that build the map, with the settings those carry', () => {
    const of = (file: string) => given(files.find(f => f.file === file)!.yml);
    for (const file of ['refresh-feeds.yml', 'rebuild-release.yml']) expect(of(file)).toEqual(expect.arrayContaining(['ATLAS_RELEASE_READS', 'ATLAS_STORE_COMPRESSED']));
  });

  it('CIV-7969: every step that builds the MCP files is told whether to compress the packs', () => {
    const builds = files.flatMap(({ file, yml }) => Object.values(yml.jobs ?? {}).flatMap(job => (job.steps ?? [])
      .filter(s => /mcp\/releaseMcpFiles\.ts/.test(s.run ?? '') && !/--upload-built/.test(s.run ?? ''))
      .map(s => [file, { ...yml.env, ...job.env, ...s.env }.ATLAS_COMPRESS_PACKS])));
    expect(builds.length).toBeGreaterThanOrEqual(4);
    expect(builds.filter(([, set]) => set !== '${{ vars.COMPRESS_PACKS }}')).toEqual([]);
  });

  it('counts a setting from the job or an earlier step, and leaves out one the step blanks or a later step writes', () => {
    const run = (step: string) => ({ run: `echo "${step}=x" >> "$GITHUB_ENV"` });
    expect(given({ env: { ATLAS_A: 1, TZ: 'x' }, jobs: { j: { env: { ATLAS_B: 1, ATLAS_C: 1 }, steps: [run('ATLAS_D'), { run: 'npm run test', env: { ATLAS_C: '' } }, run('ATLAS_E')] } } }))
      .toEqual(['ATLAS_A', 'ATLAS_B', 'ATLAS_D']);
  });
});
