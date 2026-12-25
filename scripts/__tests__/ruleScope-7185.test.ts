/**
 * CIV-7185: every settled rule written from December 25, 2026 on says what it covers, straight after What:. The older ones
 * (rules-before-scope.txt) get the line when next touched.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { atlasInternalForTests, atlasInternalPath } from '../lib/atlasInternal';
import { ruleKey, rulesIn, scopeProblem } from '../ops/ruleScope';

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

const present = atlasInternalForTests("every new rule's Scope: line");
describe.runIf(present)('the settled rules in Atlas-Internal', () => {
  it('each new or reworded rule has its Scope: line', () => {
    const old = new Set(readFileSync(join(import.meta.dirname, '../ops/rules-before-scope.txt'), 'utf8').split('\n').filter(l => l && !l.startsWith('#')));
    const dir = atlasInternalPath('docs/product/decisions');
    const rules = readdirSync(dir).filter(f => /^rules-.+\.md$/.test(f)).flatMap(f => rulesIn(readFileSync(join(dir, f), 'utf8')).map(r => ({ f, r })));
    expect(rules.length).toBeGreaterThan(100);
    const wrong = rules.filter(({ r }) => !old.has(ruleKey(r.title))).flatMap(({ f, r }) => { const p = scopeProblem(r); return p ? [`${f}:${r.line} ${p}`] : []; });
    expect(wrong, 'add "- Scope: <screens> · <agencies or routes> · <days and parts of the day> · not: <what it leaves out>" straight after What:').toEqual([]);
  });
});
