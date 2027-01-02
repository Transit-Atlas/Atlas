import { describe, expect, it } from 'vitest';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { comparableWithToday, compareHistorySides, parseAskedDate, pickSchedule, type DatedSchedule } from './atlasData/historyDates';
import type { AtlasStore } from '../shared/mcpStore';

// GitHub #1515 (CIV-4851): History schedules saved before History v2 (no v2 block) hold one direction's own wait, not the
// map's grade: Brampton 1 weekday Evening reads 20 in History's Dec 2026 while the map and route_frequency read 37. The
// answer names those schedules instead of calling every figure the map's grade.
const v1 = (label: string, year: number, by: Record<string, number>) => ({ label, year, weekdayHeadwayMin: null, headwayByPeriod: by });
const v2 = (label: string, year: number, refDate: string, by: Record<string, number>) => ({ ...v1(label, year, by), v2: { refDate, key: '1', rep: { p: by } } });
const routes: Record<string, unknown> = {
  older: { routeShortName: '1', routeName: 'Queen', snapshots: [v2('Sep 2025', 2025, '20250910', { evening: 20 }), { ...v1('Dec 2026', 2026, { evening: 20 }), olderReading: true }] },
  // A save History read again to the map's grade: no mark (snapshotReadingWay's 'reread').
  reread: { routeShortName: '1', routeName: 'Queen', snapshots: [v1('Dec 2025', 2025, { evening: 37 }), v2('Dec 2026', 2026, '20261203', { evening: 37 })] },
  v2only: { routeShortName: '1', routeName: 'Queen', snapshots: [v2('Sep 2025', 2025, '20250910', { evening: 20 }), v2('Dec 2026', 2026, '20261203', { evening: 37 })] },
};
const store = { historyIndex: async (s: string) => routes[s] ? [['1', 'Queen']] : null, historyRoute: async (s: string) => routes[s] } as unknown as AtlasStore;

describe('route_history names schedules read the older way (#1515)', () => {
  useStore(store);

  it('lists the schedules read the older way, and only those', async () => {
    const h = await routeHistory({ slug: 'older', name: 'Brampton Transit' } as never, '1', 'Weekday') as { olderReading?: string };
    expect(h.olderReading).toBe(MCP_ANSWER_NOTES.historyOlderReading('Dec 2026', 'Dec 2026', ''));
    expect(h.olderReading).toContain('not the map\'s grade');
    // CIV-6126: read after the figures, or after the one-direction line, it didn't stop an assistant setting 2019 against today.
    expect(Object.keys(h).indexOf('olderReading')).toBeLessThan(Object.keys(h).indexOf('schedules'));
    expect(h.olderReading!.indexOf("Atlas can't compare any")).toBeLessThan(h.olderReading!.indexOf("one direction's own wait"));
  });

  it("calls only a save never read again one direction's own wait (CIV-6126)", async () => {
    const h = await routeHistory({ slug: 'reread', name: 'Brampton Transit' } as never, '1', 'Weekday') as { olderReading?: string };
    expect(h.olderReading).toBe(MCP_ANSWER_NOTES.historyOlderReading('Dec 2025', '', ''));
    expect(h.olderReading).not.toContain("one direction's own wait");
    expect(h.olderReading).toContain("Atlas can't compare any schedule listed here with today's");
  });

  // Strategy, December 26: re-read saves hold the map's grade too, so the figure note excepts only the one-direction ones.
  it("figureNote's exception names only the saves holding one direction's own wait (CIV-6126)", async () => {
    const read = async (slug: string) => (await routeHistory({ slug, name: 'Brampton Transit' } as never, '1', 'Weekday') as { oneDirection?: string }).oneDirection;
    expect([await read('older'), await read('reread'), await read('v2only')]).toEqual(['Dec 2026', undefined, undefined]);
    expect(MCP_ANSWER_NOTES.historyFigure('Grade.', 'Dec 2026')).toContain("Grade. Except Dec 2026: each figure there is one direction's own wait.");
    expect(MCP_ANSWER_NOTES.historyFigure('Grade.', '')).not.toContain('Except');
  });

  it('puts what can\'t be compared straight after the list (CIV-6126)', () => {
    expect(MCP_ANSWER_NOTES.historyOlderReading('Dec 2025', '', '')).toMatch(/^These schedules were read the older way: Dec 2025\. Atlas can't compare any schedule listed here/);
  });

  it('names the schedules that do compare with today, and only where there are some (CIV-6126)', () => {
    // CDTA 10 with six years read again: without this, an assistant refused 2020 against today because the newest save was listed.
    expect(MCP_ANSWER_NOTES.historyOlderReading('Sep 2018, Nov 2026', '', 'Oct 2020, Oct 2025')).toContain("The schedules not listed here (Oct 2020, Oct 2025) can be compared with today's");
    expect(MCP_ANSWER_NOTES.historyOlderReading('Sep 2018, Nov 2026', '', '')).not.toContain('not listed here (');
  });

  it('offers a year only where the comparison itself then gives a change (CIV-6126)', () => {
    const wait = (minutes: number, doubtful = false) => ({ text: `every ${minutes} min`, minutes, trunk: null, none: false, doubtful });
    const saved = (year: number, readingWay: DatedSchedule['readingWay'], cells: DatedSchedule['cells']) =>
      ({ label: `Oct ${year}`, date: `${year}-10-07`, year, month: 10, today: false, v1: false, readingWay, cells }) as DatedSchedule;
    const today = { ...saved(2026, 'current', { amPeak: wait(30) }), label: "Today's schedule", date: '2026-12-25', month: 12, today: true } as DatedSchedule;
    const all = [
      saved(2016, 'older', { amPeak: wait(15) }), saved(2017, 'single', { amPeak: wait(15) }),
      saved(2020, 'current', { amPeak: wait(15) }),
      saved(2021, 'current', { evening: wait(20) }), // no part of the day in common with today
      saved(2022, 'current', { amPeak: wait(2, true) }), // doubtful
      saved(2023, 'reread', { amPeak: wait(17) }),
      today,
    ];
    const held = ['amPeak', 'evening'] as never;
    const offered = comparableWithToday(all, '2026-12-25', held);
    expect(offered).toContain('Oct 2020');
    // The next call, exactly as the note words it: from that year to "now".
    const gives = (year: number) => compareHistorySides(
      pickSchedule(parseAskedDate(year)!, all, '2026-12-25', held)!, pickSchedule(parseAskedDate('now')!, all, '2026-12-25', held)!,
    ).byPartOfDay.some(r => r.changeMinutes != null);
    for (const s of all.filter(x => !x.today)) expect(offered.includes(s.label), s.label).toBe(gives(s.year));
    for (const label of ['Oct 2016', 'Oct 2017', 'Oct 2021', 'Oct 2022']) expect(offered).not.toContain(label);
    expect(comparableWithToday(all.filter(s => !s.today), '2026-12-25', held)).toEqual([]);
  });

  it('says nothing extra when every schedule is read the map\'s way', async () => {
    const h = await routeHistory({ slug: 'v2only', name: 'Brampton Transit' } as never, '1', 'Weekday') as { olderReading?: string };
    expect(h.olderReading).toBeUndefined();
  });
});
