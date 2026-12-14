/**
 * Atlas-Internal#1612: schedule_changes' map grades disagreed with route_frequency. Past the slowest grade the map shows
 * Irregular (TTC 995 Evening read "every 73 min"); a part-period row gives no map grade (505 Late read "every 30 → every
 * 10" while the map keeps it at ≤60); a removed route says the days it still runs (YRT 360, Sundays).
 */
import { describe, expect, it } from 'vitest';
import { mapGradeOf, scheduleSideText } from './scheduleChangesTools';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe('schedule_changes grades read as route_frequency does (#1612)', () => {
  it('a wait past the slowest grade is Irregular, never the wait', () => {
    expect(scheduleSideText(mapGradeOf(73), true)).toBe('Irregular');
    expect(scheduleSideText(mapGradeOf(31), true)).toBe('every 60 min');
  });
  it('a part-period row points to route_frequency for the grade', () => {
    expect(MCP_ANSWER_NOTES.changesPartPeriodGrade).toMatch(/give no map grade for it, and don't call the change better or worse[^]*For today's grade call route_frequency/);
  });
  it('a removed route that runs on other days says the comparison is one day type', () => {
    expect(MCP_ANSWER_NOTES.changesRemovedOtherDays('Weekday')).toMatch(/removed on Weekdays, not that they stopped/);
  });
});
