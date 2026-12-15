import { describe, expect, it } from 'vitest';
import { buildRouteSnapshots, newBuildReport, type Candidate } from '../historyV2Build.js';
import { hiddenFigureMiss, hideHistoryFigures, parseHistoryHiddenFigures, readHistoryHiddenFigures, type HistoryHiddenFigure } from '../historyHiddenFigures.js';
import { historyDayPeriodValue } from '../../shared/historyYearMap.js';
import { PERIOD_KEYS } from '../../shared/rules/periods.js';

// CIV-5448: Winnipeg 18's Sep 2012 weekday PM peak (every 169 min, known wrong, source zip gone) is hidden by one config entry.
const entry: HistoryHiddenFigure = { route: '18', period: '20120902', day: 'rep', part: 'pmPeak', reason: 'known wrong', issue: 'CIV-5448', date: '2026-12-14' };
const rep2012 = { h: 11, p: { amPeak: 11, midday: 15, pmPeak: 169, evening: 20, late: 67 }, tp: { pmPeak: 10, late: 45 } };
const candidates: Candidate[] = [
  { periodKey: '20120902', v2: { refDate: '20120912', rep: rep2012, sat: { h: 20, p: { pmPeak: 20 } } } },
  { periodKey: '20130901', v2: { refDate: '20130911', rep: { h: 11, p: { amPeak: 11, pmPeak: 13 }, tp: { pmPeak: 10 } } } },
];
const built = () => buildRouteSnapshots('winnipeg', '18', structuredClone(candidates), 2026, newBuildReport());

describe('hideHistoryFigures (CIV-5448)', () => {
  it('removes exactly the one value: other parts of the day, other days and other years are unchanged', () => {
    const before = built();
    const { snapshots, matched } = hideHistoryFigures('18', before, [entry]);
    expect(matched).toEqual([entry]);
    const [s2012, s2013] = snapshots;
    expect(historyDayPeriodValue(s2012, 'Weekday', 'pmPeak')).toEqual({ kind: 'blank' });
    expect(s2012.v2!.rep.p).toEqual({ amPeak: 11, midday: 15, evening: 20, late: 67 });
    expect(s2012.headwayByPeriod).toEqual({ amPeak: 11, midday: 15, evening: 20, late: 67 });
    // its shared-stretch partner goes too, so no "every 10–" range is left on a blank row
    expect(s2012.v2!.rep.tp).toEqual({ late: 45 });
    for (const k of PERIOD_KEYS.filter(k => k !== 'pmPeak')) expect(historyDayPeriodValue(s2012, 'Weekday', k)).toEqual(historyDayPeriodValue(before[0], 'Weekday', k));
    expect(historyDayPeriodValue(s2012, 'Saturday', 'pmPeak')).toEqual({ kind: 'value', min: 20 });
    expect(s2012.weekdayHeadwayMin).toBe(11);
    expect(s2013).toEqual(before[1]);
    // never changed in place
    expect(before[0].v2!.rep.p!.pmPeak).toBe(169);
  });

  it('no entry, or an entry for another route, leaves the output as it was', () => {
    const before = built();
    expect(hideHistoryFigures('18', before, undefined)).toEqual({ snapshots: before, matched: [] });
    expect(hideHistoryFigures('18', before, [])).toEqual({ snapshots: before, matched: [] });
    expect(hideHistoryFigures('18', before, [{ ...entry, route: '19' }]).snapshots).toEqual(before);
  });

  it('an entry naming a period or value that is not there matches nothing (the build warns about it)', () => {
    const before = built();
    const wrongPeriod = { ...entry, period: '20120101' };
    const r = hideHistoryFigures('18', before, [wrongPeriod]);
    expect(r).toEqual({ snapshots: before, matched: [] });
    expect(hiddenFigureMiss('winnipeg', wrongPeriod)).toMatch(/winnipeg route 18 period 20120101 rep pmPeak \(CIV-5448\): historyHiddenFigures matched no figure/);
    expect(hideHistoryFigures('18', before, [{ ...entry, day: 'sun' }]).matched).toEqual([]);
  });

  it('can hide a weekend day value alone', () => {
    const before = built();
    const { snapshots, matched } = hideHistoryFigures('18', before, [{ ...entry, day: 'sat' }]);
    expect(matched).toHaveLength(1);
    expect(historyDayPeriodValue(snapshots[0], 'Saturday', 'pmPeak')).toEqual({ kind: 'blank' });
    expect(historyDayPeriodValue(snapshots[0], 'Weekday', 'pmPeak')).toEqual({ kind: 'value', min: 169 });
  });
});

describe('parseHistoryHiddenFigures', () => {
  it('throws on a malformed entry, so a typo fails here before a build', () => {
    expect(parseHistoryHiddenFigures('x', undefined)).toEqual([]);
    expect(() => parseHistoryHiddenFigures('x', {})).toThrow(/must be a list/);
    expect(() => parseHistoryHiddenFigures('x', [{ ...entry, part: 'pm' }])).toThrow(/part must be one of/);
    expect(() => parseHistoryHiddenFigures('x', [{ ...entry, day: 'weekday' }])).toThrow(/day must be one of/);
    expect(() => parseHistoryHiddenFigures('x', [{ ...entry, period: 'Sep 2012' }])).toThrow(/period key/);
    expect(() => parseHistoryHiddenFigures('x', [{ ...entry, reason: '' }])).toThrow(/reason is required/);
  });

  it('every agency config parses, and Winnipeg holds the one CIV-5448 entry', () => {
    const all = readHistoryHiddenFigures();
    expect(all.winnipeg).toEqual([expect.objectContaining({ route: '18', period: '20120902', day: 'rep', part: 'pmPeak', issue: 'CIV-5448', date: '2026-12-14' })]);
  });
});
