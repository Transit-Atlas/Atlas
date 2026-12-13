import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs CI script with no type declarations
import { applyChangedKeys, mergeRecords } from '../../.github/scripts/rebase-refresh-pr.mjs';

// CIV-4716: rebuilding #2334 on main took release-gate-holds.json's "holds" list whole, so southportlandme's hold, which
// main had deleted with the agency, came back. Lists of records are now merged record by record.
const hold = (slug: string, check: string, runs: number) => ({ slug, check, firstHeld: '2026-11-30', runs });

describe('lists of records merge one record at a time (CIV-4716)', () => {
  const before = { version: 1, holds: [hold('southportlandme', 'drop', 1), hold('dart', 'day-lost', 1), hold('bustang', 'drop', 4)] };
  const after = { version: 1, holds: [hold('southportlandme', 'drop', 2), hold('dart', 'day-lost', 2), hold('sonoma', 'drop', 1)] };
  const onMain = { version: 1, holds: [hold('dart', 'day-lost', 1), hold('bustang', 'drop', 4), hold('kingston', 'drop', 1)] };

  it('keeps main\'s deletion and additions, applies the bot\'s edits, additions and removals', () => {
    expect(applyChangedKeys(before, after, onMain).holds).toEqual([
      hold('dart', 'day-lost', 2), // the bot's edit
      hold('kingston', 'drop', 1), // added on main
      hold('sonoma', 'drop', 1), // added by the bot
    ]); // southportlandme stays deleted (main), bustang removed (bot)
  });

  it('two holds on one agency are told apart by their check', () => {
    const b = [hold('a', 'drop', 1), hold('a', 'day-lost', 1)];
    expect(mergeRecords(b, [hold('a', 'drop', 2), hold('a', 'day-lost', 1)], b)).toEqual([hold('a', 'drop', 2), hold('a', 'day-lost', 1)]);
  });

  it('lists that aren\'t uniquely named records are taken whole, as before', () => {
    expect(mergeRecords(['x'], ['y'], ['z'])).toBeNull();
    expect(mergeRecords([{ v: 1 }], [{ v: 2 }], [{ v: 3 }])).toBeNull();
    expect(mergeRecords([hold('a', 'drop', 1), hold('a', 'drop', 2)], [], [])).toBeNull();
    expect(applyChangedKeys({ tags: ['a'] }, { tags: ['b'] }, { tags: ['c'] })).toEqual({ tags: ['b'] });
  });
});
