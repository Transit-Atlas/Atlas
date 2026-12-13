import { describe, expect, it } from 'vitest';
import { closestByName, nameWordScore } from '../agencyNameMatch';

// CIV-5371: "Dufferin Statoin" listed Dufferin, Dufferin Mall and 4610 Dufferin St, not Dufferin Station.
describe('one-letter slips in the name matcher (CIV-5371)', () => {
  const stops = ['Dufferin', 'Dufferin Mall', '4610 Dufferin St', 'Dufferin Station'];
  it('a swapped pair finds the word', () => {
    expect(closestByName(stops, n => [n], n => n, 'Dufferin Statoin', 1)).toEqual(['Dufferin Station']);
  });
  it('a dropped, added or changed letter finds the word', () => {
    for (const typed of ['Dufferin Staion', 'Dufferin Stattion', 'Dufferin Stetion']) expect(closestByName(stops, n => [n], n => n, typed, 1)).toEqual(['Dufferin Station']);
  });
  it('a typo alone still counts as a clue', () => {
    expect(nameWordScore(['Kipling Station'], 'Kiplign')).toBeGreaterThan(0);
  });
  it('short words and two slips never match', () => {
    expect(nameWordScore(['Bay Street'], 'Bat')).toBe(0);
    expect(nameWordScore(['Kipling Station'], 'Kpilnig')).toBe(0);
  });
  it('an exact word still outranks a near one', () => {
    expect(closestByName(['Union Station', 'Unison Station'], n => [n], n => n, 'Union', 2)).toEqual(['Union Station', 'Unison Station']);
  });
});
