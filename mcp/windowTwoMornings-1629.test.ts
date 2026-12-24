/**
 * #1629 point 5 (CIV-6620): TTC 320 Saturday 5-6 AM read Saturday's own first hour while the note named only Overnight
 * (2-6 AM), which on Saturday's service day is Sunday morning, so an answer couldn't tell which morning it read. A window
 * before 6 AM now says which is which, and the night's hours carry "(after midnight)" as every other MCP time past midnight.
 */
import { describe, expect, it } from 'vitest';
import { serviceHourRange } from './atlasData';
import { window, windowNote } from './toolHelpers';

describe('a window before 6 AM names its two mornings (#1629)', () => {
  it('marks the night\'s hours and leaves the day\'s own hours unmarked', () => {
    expect(serviceHourRange(26)).toBe('2–3 AM (after midnight)');
    expect(serviceHourRange(5)).toBe('5–6 AM');
    expect(serviceHourRange(23)).toBe('11 PM–12 AM');
  });
  it('says which morning is which before 6 AM, and nothing more for a daytime window', () => {
    expect(windowNote(window({ from_time: '05:00', to_time: '06:00' })!)).toContain('the 5 AM hour is this day\'s own first hour');
    expect(windowNote(window({ from_time: '10:00', to_time: '12:00' })!)).not.toContain('two mornings');
  });
});
