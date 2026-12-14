/** CIV-5583: Live's map key words Bunching from the shared limits, with the same text as before. */
import { describe, expect, it } from 'vitest';
import { BUNCHING_KEY_DEFINITION } from '../LiveMapKey';

describe('the map key\'s bunching definition (CIV-5583)', () => {
  it('reads as before, from BUNCHED_GAP_SEC and GAPPED_FACTOR', () => {
    expect(BUNCHING_KEY_DEFINITION).toBe('gaps under 2 min or over 2× scheduled');
  });
});
