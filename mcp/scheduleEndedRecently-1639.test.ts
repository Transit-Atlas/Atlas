import { describe, expect, it } from 'vitest';
import { endedRecentlyIso, scheduleEndsSoon, scheduleEndedNote } from './toolHelpers';

// CIV-5280 (Atlas-Internal#1639): NFTA's schedule ended 2026-12-05 and compare_agencies gave its row with no word of it.
describe('a schedule ended under 90 days ago says so in every answer (CIV-5280)', () => {
  const today = '2026-12-13';
  it('ended under 90 days ago: ended, but not past the 90-day cut-off; current and long-ended ones are not', () => {
    expect(endedRecentlyIso('2026-12-05', today)).toBe(true);
    expect(endedRecentlyIso('2026-12-13', today)).toBe(false);
    expect(endedRecentlyIso('2027-01-02', today)).toBe(false);
    expect(endedRecentlyIso('2025-06-01', today)).toBe(false);
    expect(endedRecentlyIso('no end date', today)).toBe(false);
  });
  it('a compare row whose schedule ended keeps its figures and says it ended; a current row is unchanged', () => {
    const out = scheduleEndsSoon({ agencies: [{ agency: 'NFTA (Buffalo)', scheduleValidThrough: '2026-12-05', every: 20 }, { agency: 'Niagara Transit', scheduleValidThrough: '2027-01-02', every: 30 }] }, today) as { agencies: Record<string, unknown>[] };
    expect(out.agencies[0]).toEqual({ agency: 'NFTA (Buffalo)', scheduleValidThrough: '2026-12-05', every: 20, scheduleEnded: scheduleEndedNote('2026-12-05') });
    expect(out.agencies[1]).toEqual({ agency: 'Niagara Transit', scheduleValidThrough: '2027-01-02', every: 30 });
  });
  it('a one-agency answer uses the same words', () => {
    expect(scheduleEndsSoon({ agency: 'NFTA (Buffalo)', scheduleValidThrough: '2026-12-05' }, today)).toMatchObject({ scheduleEnded: scheduleEndedNote('2026-12-05') });
  });
});
