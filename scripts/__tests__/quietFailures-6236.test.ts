import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { failedInBody, failingNow, quietFailuresBody, parseSteps } from '../ops/tell-quiet-failures.ts';
import { oneIssueAction } from '../ops/oneIssue.ts';

/** CIV-6236: a step that may fail without failing its run opens one issue, which updates and closes itself. */
const ROOT = new URL('../..', import.meta.url).pathname;
type Step = { id?: string; name?: string; run?: string; if?: string; env?: Record<string, string>; 'continue-on-error'?: unknown };
const tellers = readdirSync(join(ROOT, '.github/workflows')).filter(f => f.endsWith('.yml')).flatMap(f => {
  const yml = load(readFileSync(join(ROOT, '.github/workflows', f), 'utf8')) as { jobs: Record<string, { steps?: Step[] }> };
  return Object.values(yml.jobs).flatMap(j => (j.steps ?? []).map((step, i) => ({ f, step, i, steps: j.steps! }))).filter(t => t.step.run?.includes('tell-quiet-failures.ts'));
});
const allowed = JSON.parse(readFileSync(join(ROOT, 'scripts/ops/hidden-failures.json'), 'utf8')) as Record<string, Record<string, { why: string }>>;

describe('which steps are failing', () => {
  it('counts a failed and a timed-out step, not a passed one', () => {
    expect(failingNow(parseSteps('failure A step\ncancelled Slow one\nsuccess Fine\n'), [])).toEqual(['A step', 'Slow one']);
  });
  it('a skipped step neither opens the issue nor closes it', () => {
    expect(failingNow(parseSteps('skipped B'), [])).toEqual([]);
    expect(failingNow(parseSteps('skipped B\nsuccess A'), ['A', 'B'])).toEqual(['B']);
  });
  it('a wrong step id (no outcome) stops it, as does an empty list', () => {
    expect(() => parseSteps(' List held agencies')).toThrow(/step's id/);
    expect(() => parseSteps('\n')).toThrow();
  });
  it('one issue: opened once, left alone while the same steps fail, updated on a change, closed when all pass', () => {
    const before = failedInBody(quietFailuresBody('Daily feed check', ['B', 'A'], 'https://x/1'));
    expect(before).toEqual(['A', 'B']);
    expect([oneIssueAction(['A', 'B'], null), oneIssueAction(['B', 'A'], before), oneIssueAction(['A'], before), oneIssueAction([], before)]).toEqual(['open', 'none', 'update', 'close']);
  });
});

describe('the workflows that use it', () => {
  it.each(tellers)('$f: names real steps that may fail, comes after them, and may not fail quietly itself', ({ f, step, i, steps }) => {
    expect(step['continue-on-error']).toBeUndefined();
    expect(step.if).toContain('!cancelled()');
    expect(step.env).toMatchObject({ ISSUES_TOKEN: '${{ secrets.ATLAS_INTERNAL_ISSUES_TOKEN }}', RUN_URL: expect.stringContaining('github.run_id') });
    const lines = step.env!.STEPS.trim().split('\n');
    for (const line of lines) {
      const [, id, name] = /^\$\{\{ steps\.([\w-]+)\.outcome \}\} (.+)$/.exec(line.trim()) ?? [];
      const at = steps.findIndex(s => s.id === id);
      expect(at, `${f}: ${line}`).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(i);
      expect(steps[at]).toMatchObject({ name, 'continue-on-error': true });
      expect(allowed[f][name].why).toContain(step.name);
    }
  });
  it('the daily feed check watches both held-agencies steps', () => {
    expect(tellers.find(t => t.f === 'daily-feed-check.yml')!.step.env!.STEPS).toMatch(/List held agencies[\s\S]*File or update the held agencies issue/);
  });
});
