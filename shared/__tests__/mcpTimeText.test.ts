import { describe, expect, it } from 'vitest';
import { weekdayDate } from '../dateText';
import { periodWithHours } from '../config';
import { agencyNow } from '../../mcp/nowClock';
import { parsePeriod } from '../../mcp/atlasData';

// CIV-4001: the MCP writes times, dates and periods through the shared helpers, and reads a period one way.
describe('MCP time, date and period text', () => {
  it('writes a reading day as "Thu, Dec 3"', () => {
    expect(weekdayDate('2026-12-03')).toBe('Thu, Dec 3');
    expect(weekdayDate('20261206')).toBe('Sun, Dec 6');
    expect(weekdayDate('not a date')).toBeNull();
  });

  it('writes a period with its hours', () => {
    expect(periodWithHours('pmPeak')).toBe('PM peak (3–7 PM)');
    expect(periodWithHours('late')).toBe('Late (11 PM–2 AM)');
  });

  it('writes "now" in the app time format, no ":00" on the hour', () => {
    const at = (iso: string) => agencyNow({ slug: 'ttc', name: 'TTC' }, 'America/Toronto', Date.parse(iso));
    expect(at('2026-12-03T22:00:00Z').used).toBe("Weekday, PM peak (3–7 PM): it's 5 PM Thu in America/Toronto");
    expect(at('2026-12-03T22:40:00Z').used).toBe("Weekday, PM peak (3–7 PM): it's 5:40 PM Thu in America/Toronto");
  });

  it('reads a period by key or name, however it is spelled', () => {
    for (const p of ['PM peak', 'pm peak', 'pmPeak', 'pm-peak', 'PM_PEAK']) expect(parsePeriod(p)).toBe('pmPeak');
    expect(parsePeriod('nonsense')).toBeNull();
  });
});
