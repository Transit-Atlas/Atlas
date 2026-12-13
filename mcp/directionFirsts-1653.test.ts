/**
 * Transit-Atlas/Atlas-Internal#1653 (CIV-5380): a route's first trip is never later than one of its directions' own first.
 * GO Barrie on a Saturday read "first 3:17 PM" beside its southbound's 2:05 PM from Allandale Waterfront.
 */
import { describe, expect, it } from 'vitest';
import { withDirectionFirsts } from './atlasData/figures';

describe('the line\'s first is the earliest direction\'s first (#1653)', () => {
  const span = { first: '3:17 PM', last: '10:54 PM', breaks: [] };
  it('takes an earlier direction first', () => {
    expect(withDirectionFirsts(span, [{ first: '4:54 PM' }, { first: '2:05 PM' }])?.first).toBe('2:05 PM');
  });
  it('keeps the line\'s first where no direction starts earlier', () => {
    expect(withDirectionFirsts(span, [{ first: '3:17 PM' }, { first: '4:54 PM' }])).toBe(span);
  });
  it('replaces an hour-only first by an exact one before that hour ends, never by a later one', () => {
    const hourly = { first: 'during the 3 PM hour', last: null };
    expect(withDirectionFirsts(hourly, [{ first: '3:40 PM' }])?.first).toBe('3:40 PM');
    expect(withDirectionFirsts(hourly, [{ first: '4:10 PM' }])).toBe(hourly);
  });
  it('ignores directions with no exact first, and a route with none', () => {
    expect(withDirectionFirsts(span, [{ first: null }, { first: 'during the 1 PM hour' }])).toBe(span);
    expect(withDirectionFirsts(null, [{ first: '2:05 PM' }])).toBeNull();
  });
});
