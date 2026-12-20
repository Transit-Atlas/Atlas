import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-6105: two runs can append to the same month file at EOF within seconds, so the retry must not lose this
 * run's lines. Reads the action as text; scripts/ops/guard-tests.txt lists it.
 */
const action = readFileSync(join(import.meta.dirname, '../../.github/actions/record-api-spend/action.yml'), 'utf8');

describe('record-api-spend action (CIV-6105)', () => {
  it('truncates the spend file only after a push or when nothing changed', () => {
    const truncations = action.split('\n').filter(l => l.includes(': > "$SPEND_FILE"'));
    expect(truncations.length).toBeGreaterThan(0);
    for (const l of truncations) expect(l, l).toMatch(/git push|git diff --cached/);
  });

  it('re-appends from the spend file after a rebase conflict instead of losing the lines', () => {
    expect(action).toContain('git rebase --abort');
    expect(action).toContain('git reset --hard origin/main');
    expect(action.slice(action.indexOf('git reset --hard origin/main'))).toContain('append_spend');
  });
});
