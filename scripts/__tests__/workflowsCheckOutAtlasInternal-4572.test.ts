import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { load } from 'js-yaml';

/**
 * CIV-4572: the guard tests read the private Atlas-Internal repo (docs, decisions, question bank), and in GitHub Actions a
 * missing checkout fails them instead of skipping. merge-check-tag.yml once ran the tests without it (run 48926821508). Every
 * workflow job that runs vitest, directly or through a script it calls (followed through sourced and called files), must
 * use the .github/actions/atlas-internal checkout.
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

type Step = { uses?: string; run?: string };
const jobs = readdirSync(WORKFLOWS).filter(f => f.endsWith('.yml')).flatMap(file => {
  const wf = load(readFileSync(join(WORKFLOWS, file), 'utf8')) as { jobs?: Record<string, { steps?: Step[] }> };
  return Object.entries(wf.jobs ?? {}).map(([job, { steps = [] }]) => ({ file, job, steps }));
});
const testJobs = jobs.filter(j => runsTests(j.steps.map(s => s.run ?? '').join('\n'), '', new Set()));

describe('every workflow job that runs the tests checks out Atlas-Internal (CIV-4572)', () => {
  it('finds the test jobs, merge checks included', () => {
    const names = testJobs.map(j => `${j.file} ${j.job}`);
    expect(names).toEqual(expect.arrayContaining(['ci.yml test', 'merge-check-tag.yml alone', 'merge-check-tag.yml result', 'worker-check-tag.yml check']));
  });
  for (const { file, job, steps } of testJobs) {
    it(`${file} > ${job}`, () => {
      const checkout = steps.findIndex(s => s.uses?.startsWith('actions/checkout'));
      const internal = steps.findIndex(s => s.uses === './.github/actions/atlas-internal');
      expect(internal, 'add `- uses: ./.github/actions/atlas-internal` (with the ATLAS_INTERNAL_READ_TOKEN) after the checkout').toBeGreaterThan(checkout);
    });
  }
});
