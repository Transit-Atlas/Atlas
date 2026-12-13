import { describe, expect, it } from 'vitest';
import { FEATURE_PAGES, FEATURES_INVENTORY } from '../featureInventory';

// CIV-5327: the one feature list. Each feature once, one home, and the home is never also a "line and link" page.
describe('the feature inventory (CIV-5327)', () => {
  it('lists each feature once, on pages it knows, with its home never repeated among the link pages', () => {
    const keys = FEATURES_INVENTORY.map(f => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of FEATURES_INVENTORY) {
      for (const p of [...f.today, ...f.also, ...(f.home ? [f.home] : [])]) expect(FEATURE_PAGES[p], `${f.key}: ${p}`).toBeTruthy();
      if (f.home) expect(f.also, f.key).not.toContain(f.home);
      if (!f.home) expect(f.homeNote, f.key).toBeTruthy();
    }
  });
});
