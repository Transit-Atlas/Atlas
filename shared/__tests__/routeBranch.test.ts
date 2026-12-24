import { describe, expect, it } from 'vitest';
import { deriveRouteBranch } from '../routeBranch';

describe('deriveRouteBranch', () => {
  it('derives Ride On Flash branches from trip headsigns', () => {
    expect(deriveRouteBranch('rideon', 'FLASH', 'Briggs Chaney Park & Ride (Orange)')).toBe('Orange');
    expect(deriveRouteBranch('rideon', 'FLASH', 'Silver Spring Station ( Blue)')).toBe('Blue');
  });

  it('derives it where the feed writes the branch name first (CIV-6749)', () => {
    expect(deriveRouteBranch('rideon', 'FLASH', '(Blue) Columbia Merriweather Dr')).toBe('Blue');
    expect(deriveRouteBranch('rideon', 'FLASH', '( Blue) Silver Spring Station')).toBe('Blue');
    expect(deriveRouteBranch('rideon', 'FLASH', 'Silver Spring (Blue) Station')).toBeNull();
  });

  it('does not apply the feed-specific rule to other routes', () => {
    expect(deriveRouteBranch('rideon', 'FLASH', 'Silver Spring Station')).toBeNull();
    expect(deriveRouteBranch('other', 'FLASH', 'Silver Spring Station (Orange)')).toBeNull();
  });
});
