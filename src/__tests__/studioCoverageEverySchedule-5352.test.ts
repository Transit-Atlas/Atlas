import { describe, expect, it } from 'vitest';
import { historyPills } from '../pages/StudioCoveragePage';
import { COVERAGE_HISTORY } from '../../shared/noticeCopy/coverage';
import { HISTORY_EVERY_SCHEDULE_CHANGE } from '../../shared/historyScheduleChanges';
import type { CoverageRow } from '../../shared/coverageRows';

const row = (slug: string, history: boolean, historyYears = 0): CoverageRow => ({
  slug, name: slug, place: null, focus: true, history, historyYears,
  liveRecorded: false, liveRealtime: false, liveReport: false, studioSchedule: false, studioVehicles: false, mcpLive: null, mcpLiveFrom: null,
});

// CIV-5352 (Ryan: "differentiate normal 10 year history agencies from 10 year plus more than onve per year agencies").
describe('Coverage History cell: Every schedule (CIV-5352)', () => {
  const [slug, every] = Object.entries(HISTORY_EVERY_SCHEDULE_CHANGE)[0];

  it('adds Every schedule, with its hover, beside the years for an agency read at every schedule change', () => {
    const pills = historyPills(row(slug, true));
    expect(pills.map(p => p.label)).toEqual([COVERAGE_HISTORY.public, COVERAGE_HISTORY.everySchedule]);
    expect(pills[1].title).toBe(COVERAGE_HISTORY.everyScheduleHover(every.sinceYear));
  });

  it('keeps a once-a-year agency to its years alone, and an agency with no History to nothing', () => {
    expect(historyPills(row('not-on-the-list', true)).map(p => p.label)).toEqual([COVERAGE_HISTORY.public]);
    expect(historyPills(row(slug, false, 0))).toEqual([]);
  });
});
