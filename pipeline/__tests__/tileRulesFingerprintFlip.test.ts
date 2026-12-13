// CIV-5078: the tile rules fingerprint hashes behaviour, so a real rule change must still move it (and fail
// releaseGuard.test.ts until TILE_RULES_PIN, and TILE_RULES_VERSION if needed, are updated). Here one public tier limit
// is moved 5 minutes, as a rule change would, and the fingerprint must leave the pinned one.
import { describe, expect, it, vi } from 'vitest';
import { TILE_RULES_PIN, tileRulesFingerprint } from './tileRulesBehaviour';

vi.mock('../../shared/rules/frequency', async importOriginal => {
  const real = await importOriginal<typeof import('../../shared/rules/frequency')>();
  return { ...real, PUBLIC_TIER_MAXES: real.PUBLIC_TIER_MAXES.map((max, i) => (i === real.PUBLIC_TIER_MAXES.length - 2 ? max - 5 : max)) };
});

describe('tile rules fingerprint follows behaviour (CIV-5078)', () => {
  it('changes when one tier limit moves', () => {
    expect(tileRulesFingerprint()).not.toBe(TILE_RULES_PIN.fingerprint);
  });
});
