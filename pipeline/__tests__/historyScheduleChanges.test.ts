import { describe, expect, it } from 'vitest';
import { buildRouteSnapshots, newBuildReport, type Candidate } from '../historyV2Build';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  it('lists MBTA in the shared opt-in, from 2022, anchored on the fall schedule', () => {
    expect(mbta).toEqual({ sinceYear: 2022, anchorMmdd: 900 });
  });

  it('keeps every one of the MBTA pilot periods, the December 2022 one included', () => {
    const sources = JSON.parse(readFileSync(resolve('config/history-backfill-sources.json'), 'utf8')) as { mbta: Record<string, unknown> };
    const pilot = Object.keys(sources.mbta).filter(k => /^\d{8}$/.test(k));
    expect(pilot).toHaveLength(13);
    // Each is read in the week after its zip's date (20221209 reads 20221214); the yearly fall readings sit beside them.
    const readOn = (key: string) => { const d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6) + 5)); return d.toISOString().slice(0, 10).replaceAll('-', ''); };
    const falls = ['20220902', '20230901', '20240901', '20250902', '20260902'].map(k => side(k, readOn(k), 10));
    const report = newBuildReport();
    const out = buildRouteSnapshots('mbta', '1', [...falls, ...pilot.map(k => side(k, readOn(k), 12))], 2026, report, { everyScheduleChange: mbta });
    expect(out.filter(s => s.scheduleChange).map(s => s.periodKey)).toEqual(pilot);
    expect(report.superseded).toBe(0);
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
    const out = buildRouteSnapshots('mbta', '1', [side('20210301', '20210309', 15), side('20210901', '20210915', 13), ...cands], 2026, newBuildReport(), { everyScheduleChange: mbta });
    expect(out.filter(s => s.year === 2021).map(s => s.periodKey)).toEqual(['20210901']);
  });

  // CIV-5876: Spokane's History+ from 2024; the September schedule stays the year's reading over a v1 change file.
  it('keeps every Spokane schedule from 2024, the September one as the year, over the old change files', () => {
    const spokane = HISTORY_EVERY_SCHEDULE_CHANGE.spokane;
    expect(spokane).toEqual({ sinceYear: 2024, anchorMmdd: 1000 });
    const sources = JSON.parse(readFileSync(resolve('config/history-backfill-sources.json'), 'utf8')) as { spokane: Record<string, unknown> };
    const keys = Object.keys(sources.spokane).filter(k => /^\d{8}$/.test(k));
    expect(keys.filter(k => k < '2024')).toEqual(['20150920', '20220918']);
    const v1 = (periodKey: string, headway: number): Candidate => ({ periodKey, change: { periodKey, headway } as Candidate['change'] });
    const report = newBuildReport();
    const out = buildRouteSnapshots('spokane', '4', [v1('20250118', 20), v1('20260919', 20), ...keys.map(k => side(k, k, 15))], 2026, report, { everyScheduleChange: spokane });
    expect(out.filter(s => !s.scheduleChange).map(s => s.periodKey)).toEqual(['20150920', '20220918', '20240915', '20250921', '20260920']);
    expect(out.filter(s => s.scheduleChange).map(s => s.periodKey)).toEqual(['20240121', '20240526', '20250119', '20250518', '20250803', '20251130', '20260118', '20260517']);
  });

  it('changes nothing for an agency without the opt-in', () => {
    const report = newBuildReport();
    const out = buildRouteSnapshots('ttc', '29', cands, 2026, report);
    expect(out.map(s => s.periodKey)).toEqual(['20220901', '20231202']);
    expect(out.some(s => s.scheduleChange)).toBe(false);
    expect(report.superseded).toBe(3);
  });

});
