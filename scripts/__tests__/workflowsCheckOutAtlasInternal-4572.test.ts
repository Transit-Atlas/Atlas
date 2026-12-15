import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { load } from 'js-yaml';

/**
 * CIV-4572: the guard tests read the private Atlas-Internal repo (docs, decisions, question bank), and in GitHub Actions a
 * missing checkout fails them instead of skipping. merge-check-tag.yml once ran the tests without it (run 48926821508). Every
 * workflow job that runs vitest, directly or through a script it calls (followed through sourced and called files), must
 * use the .github/actions/atlas-internal checkout. CIV-5856: a job whose test steps all set ATLAS_SKIP_INTERNAL_TESTS=1 runs
 * without it (vitest.config.ts excludes scripts/ci/internal-repo-tests.txt there); ci.yml's internal-tests job runs that list.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const WORKFLOWS = join(ROOT, '.github/workflows');
const TESTS = /\bvitest\b|npm (?:run -s |run )?test\b|npm test\b/;
const SCRIPT_REF = /((?:\$\{?here\}?\/)?[\w/.-]+\.(?:sh|mjs|cjs|ts|js))\b/g;

function runsTests(text: string, dir: string, seen: Set<string>): boolean {
  if (TESTS.test(text)) return true;
  for (const [, ref] of text.matchAll(SCRIPT_REF)) {
    const rel = ref.replace(/^\$\{?here\}?\//, '');
    const path = /^(scripts|\.github)\//.test(rel) ? join(ROOT, rel) : join(dir || ROOT, rel);
    if (seen.has(path) || !existsSync(path) || statSync(path).isDirectory()) continue;
    seen.add(path);
    if (runsTests(readFileSync(path, 'utf8'), dirname(path), seen)) return true;
  }
  return false;
}

type Step = { uses?: string; run?: string; env?: Record<string, unknown> };
const jobs = readdirSync(WORKFLOWS).filter(f => f.endsWith('.yml')).flatMap(file => {
  const wf = load(readFileSync(join(WORKFLOWS, file), 'utf8')) as { jobs?: Record<string, { steps?: Step[] }> };
  return Object.entries(wf.jobs ?? {}).map(([job, { steps = [] }]) => ({ file, job, steps }));
});
const runsTestsIn = (steps: Step[]) => runsTests(steps.map(s => s.run ?? '').join('\n'), '', new Set());
const skipsInternal = (s: Step) => String(s.env?.ATLAS_SKIP_INTERNAL_TESTS ?? '') === '1';
// Jobs whose every test-running step excludes the Atlas-Internal readers need no checkout.
const testJobs = jobs.filter(j => runsTestsIn(j.steps) && !j.steps.filter(s => runsTestsIn([s])).every(skipsInternal));

describe('every workflow job that runs the tests checks out Atlas-Internal (CIV-4572)', () => {
  it('finds the test jobs, merge checks included', () => {
    const names = testJobs.map(j => `${j.file} ${j.job}`);
    expect(names).toEqual(expect.arrayContaining(['ci.yml internal-tests', 'merge-check-tag.yml alone', 'merge-check-tag.yml result', 'worker-check-tag.yml check']));
  });
  it('the sharded ci.yml test job skips the Atlas-Internal readers instead of checking the repo out (CIV-5856)', () => {
    const test = jobs.find(j => j.file === 'ci.yml' && j.job === 'test');
    expect(test && runsTestsIn(test.steps)).toBe(true);
    expect(testJobs.some(j => j.file === 'ci.yml' && j.job === 'test')).toBe(false);
  });
  it('every test that calls atlasInternalForTests is in scripts/ci/internal-repo-tests.txt (CIV-5856)', () => {
    const listed = new Set(readFileSync(join(ROOT, 'scripts/ci/internal-repo-tests.txt'), 'utf8').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean));
    const callers = execFileSync('git', ['grep', '-l', 'atlasInternalForTests(', '--', '*.test.ts', '*.test.tsx', '*.test.mjs'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(f => f && f !== 'scripts/__tests__/workflowsCheckOutAtlasInternal-4572.test.ts');
    expect(callers.length).toBeGreaterThan(0);
    expect(callers.filter(f => !listed.has(f)), 'add these paths to scripts/ci/internal-repo-tests.txt').toEqual([]);
    for (const f of listed) expect(existsSync(join(ROOT, f)), f).toBe(true);
  });
  for (const { file, job, steps } of testJobs) {
    it(`${file} > ${job}`, () => {
      const checkout = steps.findIndex(s => s.uses?.startsWith('actions/checkout'));
      const internal = steps.findIndex(s => s.uses === './.github/actions/atlas-internal');
      expect(internal, 'add `- uses: ./.github/actions/atlas-internal` (with the ATLAS_INTERNAL_READ_TOKEN) after the checkout').toBeGreaterThan(checkout);
    });
  }
});
