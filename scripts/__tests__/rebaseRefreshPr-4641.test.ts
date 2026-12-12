import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs CI script with no type declarations
import { applyChangedKeys } from '../../.github/scripts/rebase-refresh-pr.mjs';

// CIV-4641 (Atlas-Internal#1320): a conflicting refresh pull request is rebuilt on main key by key, so the week's feed
// versions land and a config edit made on main meanwhile survives (the 12-07 run's PR #2275 was closed instead).
describe('applyChangedKeys', () => {
  const before = { slug: 'dart', commonName: 'DART', lastFeedVersion: 'V761', lastFeedExpiry: '20261206', stale: true };
  const after = { slug: 'dart', commonName: 'DART', lastFeedVersion: 'V772', lastFeedExpiry: '20261220', lastRefreshedAt: '2026-12-07' };

  it('applies the keys the bot changed, added and removed, and keeps main\'s edits to the rest', () => {
    const onMain = { slug: 'dart', commonName: 'Dallas DART', lastFeedVersion: 'V761', lastFeedExpiry: '20261206', stale: true, notes: 'added on main' };
    expect(applyChangedKeys(before, after, onMain)).toEqual({
      slug: 'dart', commonName: 'Dallas DART', lastFeedVersion: 'V772', lastFeedExpiry: '20261220', notes: 'added on main', lastRefreshedAt: '2026-12-07',
    });
  });
  it('keeps main\'s key order, with the bot\'s new keys at the end', () => {
    const out = applyChangedKeys(before, after, { slug: 'dart', lastFeedExpiry: '20261206', commonName: 'DART', lastFeedVersion: 'V761', stale: true });
    expect(Object.keys(out)).toEqual(['slug', 'lastFeedExpiry', 'commonName', 'lastFeedVersion', 'lastRefreshedAt']);
  });
  it('changes nothing where the bot changed nothing', () => {
    const onMain = { slug: 'x', a: 1 };
    expect(applyChangedKeys({ slug: 'x', a: 0 }, { slug: 'x', a: 0 }, onMain)).toEqual(onMain);
  });
});
