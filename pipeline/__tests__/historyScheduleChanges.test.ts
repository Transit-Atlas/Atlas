import { describe, expect, it } from 'vitest';
import { buildRouteSnapshots, newBuildReport, type Candidate } from '../historyV2Build';
import { HISTORY_EVERY_SCHEDULE_CHANGE } from '../../shared/historyScheduleChanges';

// CIV-5110: an agency in HISTORY_EVERY_SCHEDULE_CHANGE keeps every schedule change from sinceYear; the fall reading
// stays the year's reading and the others come back marked scheduleChange. Every other agency keeps one per year.
const side = (periodKey: string, refDate: string, h: number): Candidate => ({ periodKey, v2: { refDate, rep: { h } } });
const mbta = HISTORY_EVERY_SCHEDULE_CHANGE.mbta;
const cands = [
  side('20220901', '20221012', 10),
  side('20230203', '20230208', 12), // Winter 2023
  side('20230417', '20230419', 11), // Spring 2023
  side('20230901', '20230927', 9), // Fall 2023, the year's reading
  side('20231202', '20231206', 14), // Winter 2024 rating, read in December 2023
];

describe('every schedule change (CIV-5110)', () => {
  it('lists MBTA in the shared opt-in, from 2023, anchored on the fall schedule', () => {
    expect(mbta).toEqual({ sinceYear: 2023, anchorMmdd: 900 });
  });

  it('keeps the fall reading as the year and returns the other changes marked', () => {
    const report = newBuildReport();
    const out = buildRouteSnapshots('mbta', '1', cands, 2026, report, { everyScheduleChange: mbta });
    const main = out.filter(s => !s.scheduleChange);
    expect(main.map(s => s.periodKey)).toEqual(['20220901', '20230901']);
    expect(out.filter(s => s.scheduleChange).map(s => s.periodKey)).toEqual(['20230203', '20230417', '20231202']);
    expect(out.map(s => s.periodKey)).toEqual(['20220901', '20230203', '20230417', '20230901', '20231202']);
    expect(report.superseded).toBe(0);
  });

  it('leaves years before sinceYear at one reading', () => {
    const out = buildRouteSnapshots('mbta', '1', [side('20220301', '20220309', 15), ...cands], 2026, newBuildReport(), { everyScheduleChange: mbta });
    expect(out.filter(s => s.year === 2022).map(s => s.periodKey)).toEqual(['20220901']);
  });

  it('changes nothing for an agency without the opt-in', () => {
    const report = newBuildReport();
    const out = buildRouteSnapshots('ttc', '29', cands, 2026, report);
    expect(out.map(s => s.periodKey)).toEqual(['20220901', '20231202']);
    expect(out.some(s => s.scheduleChange)).toBe(false);
    expect(report.superseded).toBe(3);
  });

});
