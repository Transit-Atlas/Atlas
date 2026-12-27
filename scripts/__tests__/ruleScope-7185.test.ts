/**
 * CIV-7185: every settled rule written from December 25, 2026 on says what it covers, straight after What:. The older ones
 * (rules-before-scope.txt) get the line when next touched.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { atlasInternalDir, atlasInternalForTests } from '../lib/atlasInternal';
import { rulesIn, scopeProblem } from '../ops/ruleScope';
// @ts-expect-error: a plain-node .mjs script with no type file.
import { ruleScopeProblems, statusLineProblems } from '../ops/ruleScopeCheck.mjs';

const GOOD = '  - Scope: route cards · every agency · weekdays, 6 to 9 AM · not: nothing';
const rule = (...lines: string[]) => rulesIn(['- **A new rule**', '  - What: something.', ...lines, '  - Why: because.'].join('\n'))[0];

describe("a rule's Scope: line", () => {
  it('fails a new rule without it, in the wrong place or with a part missing', () => {
    expect(scopeProblem(rule())).toContain('no Scope: line');
    expect(scopeProblem(rule('  - Source: somewhere', GOOD))).toContain('straight after What:');
    expect(scopeProblem(rule('  - Scope: route cards · every agency · not: nothing'))).toContain('all four parts');
    expect(scopeProblem(rule('  - Scope: route cards · every agency · all days · stop cards'))).toContain('all four parts');
    expect(scopeProblem(rule(GOOD))).toBeNull();
  });

  it('reads both ways a rule is written, and no heading without a What:', () => {
    expect(rulesIn('# Topic\n\n## A group\n\n- **One**\n  - What: x\n\n## Two (CIV-1)\n- What: y\n').map(r => r.title)).toEqual(['One', 'Two (CIV-1)']);
  });
});

// CIV-7623: a rule with "not yet:" for "not:" was pushed to Atlas-Internal and turned back five Atlas branches.
describe('the check Atlas-Internal runs on its own pushes', () => {
  const script = resolve('scripts/ops/ruleScopeCheck.mjs');
  const check = (last: string, rules = 101, linked = false) => {
    const dir = mkdtempSync(join(tmpdir(), 'rule-scope-'));
    try {
      mkdirSync(join(dir, 'docs/product/decisions'), { recursive: true });
      const one = (n: number, end: string) => `- **Made-up rule ${n}**\n  - What: x\n  - Scope: cards · every agency · all days · ${end}\n`;
      writeFileSync(join(dir, 'docs/product/decisions/rules-made-up.md'), Array.from({ length: rules }, (_, i) => one(i, i === 1 ? last : 'not: nothing')).join(''));
      if (linked) symlinkSync(resolve('.'), join(dir, 'atlas'));
      const r = spawnSync(process.execPath, [linked ? join(dir, 'atlas/scripts/ops/ruleScopeCheck.mjs') : script, dir], { encoding: 'utf8' });
      return { status: r.status, out: r.stdout + r.stderr };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('fails, naming the file, the line and what is missing, and never the private title', () => {
    const r = check('not yet: trains');
    expect(r.status).toBe(1);
    expect(r.out).toContain('::error file=docs/product/decisions/rules-made-up.md,line=6::rules-made-up.md, line 6: this rule needs all four parts: screens · agencies or routes · days and parts of the day · not: what it leaves out (the last one doesn\'t start with "not:")');
    expect(r.out).not.toContain('Made-up rule');
  });

  // Run through a linked folder it used to do nothing, print nothing and look like a pass.
  it('checks just the same when its folder is reached through a link', () => {
    expect(check('not yet: trains', 101, true)).toEqual(check('not yet: trains'));
    expect(check('not: trains', 101, true).out).toContain('(101 rules read)');
  });

  it('passes good rules, and fails when it can find hardly any', () => {
    expect(check('not: trains').status).toBe(0);
    expect(check('not: trains', 5)).toMatchObject({ status: 1, out: expect.stringContaining('only 5 rules found') });
  });

  it('fails on a Status: line written another way (CIV-7396)', () => {
    expect(check('not: nothing\n  - Status: CIV-1 soon.')).toMatchObject({ status: 1, out: expect.stringContaining('rules-made-up.md, line 7 has a Status: line') });
  });
});

const present = atlasInternalForTests("every new rule's Scope: line");
describe.runIf(present)('the settled rules in Atlas-Internal', () => {
  it('each new or reworded rule has its Scope: line', () => {
    const { read, problems } = ruleScopeProblems(atlasInternalDir());
    expect(read).toBeGreaterThan(100);
    expect(problems, 'add "- Scope: <screens> · <agencies or routes> · <days and parts of the day> · not: <what it leaves out>" straight after What:').toEqual([]);
  });

  it("each new decision and its rule say whether the fix is on main (CIV-7396)", () => {
    expect(statusLineProblems(atlasInternalDir())).toEqual([]);
  });
});
