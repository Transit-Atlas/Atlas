import { describe, expect, it } from 'vitest';
import { agencyNow } from './nowClock';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { dayStartHas, windowHas } from './atlasData/timeWindows';

// CIV-5925 (Atlas-Internal#1789): at Monday 5:47 AM "now" is Sunday's Overnight by the service-day rule, but Monday's own
// first trips (TTC 504 from 4:03 AM) already run, and the hourly list read only Sunday's file, so it came back empty.
describe('"now" before 6 AM names the new day too (CIV-5925)', () => {
  const ttc = { slug: 'ttc', name: 'TTC' };
  const at = (iso: string) => agencyNow(ttc, 'America/Toronto', Date.parse(iso));

  it('Monday 5:47 AM is Sunday\'s Overnight, with Monday as the new day', () => {
    const n = at('2026-12-14T10:47:00Z');
    expect(n.day).toBe('Sunday');
    expect(n.period).toBe('overnight');
    expect(n.newDay).toBe('Weekday');
    expect(n.minutes).toBe(29 * 60 + 47);
  });

  it('Saturday 1 AM is Friday\'s service, with Saturday as the new day', () => {
    expect(at('2026-12-19T06:00:00Z')).toMatchObject({ day: 'Weekday', newDay: 'Saturday' });
  });

  it('after 6 AM there is no new day', () => {
    expect(at('2026-12-14T11:05:00Z')).not.toHaveProperty('newDay');
  });

  it('the new day\'s hour is read as its start only, never its own night tail', () => {
    const w = { start: 347, end: 407 };
    expect(dayStartHas(360, w)).toBe(true);
    expect(dayStartHas(360 + 1440, w)).toBe(false);
    expect(windowHas(360 + 1440, w)).toBe(true);
  });

  it('the note tells the assistant to give both days', () => {
    expect(MCP_ANSWER_NOTES.newDay('Weekday', 'newDayHourly')).toMatch(/Weekday's own first trips/);
  });
});
