import { describe, expect, it } from 'vitest';
import { historyShowsRange } from './tools';

// CIV-4970 (Transit-Atlas/Atlas-Internal#1531): TTC 29's year-by-year History read "every 8–16 min" in Oct 2024 and Nov 2026
// and "every 8 min" in Sep 2025 with no note, and answers read the switch as a change in service. Only Oct 2024 and Nov 2026
// hold a shared-stretch figure (trunk 8 beside the branches' 16), so History's one range rule shows a range for them alone.
// The plain answer now carries historyRange, as the two-date comparison does, wherever a schedule shows a range.
const row = (schedule: string, am: string) => ({ schedule, 'AM peak': am });

describe('historyShowsRange', () => {
  it('is true where a schedule shows a range (TTC 29 weekday)', () => {
    expect(historyShowsRange({ schedules: [row('Oct 2024', 'every 8–16 min'), row('Sep 2025', 'every 8 min'), row('Nov 2026', 'every 8–16 min')] })).toBe(true);
  });
  it('is true for a doubtful-marked range too', () => {
    expect(historyShowsRange({ schedules: [row('Oct 2015', 'every 2–9 min (doubtful: likely a data error, being checked)')] })).toBe(true);
  });
  it('is false where every schedule gives one figure, or there are no schedules', () => {
    expect(historyShowsRange({ schedules: [row('Oct 2019', 'every 8 min'), row('Today', 'every 9 min (the map\'s frequency filter keeps it at ≤10 min)')] })).toBe(false);
    expect(historyShowsRange({ history: null })).toBe(false);
  });
});
