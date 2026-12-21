import { describe, expect, it } from 'vitest';
import { scheduledNowFigures } from '../fleetModel';
import { fleetByModeAtHour, modeScheduledByHour, modeScheduledByPeriod } from '../fleetModes';
import { agencyScheduledAtHour, agencyScheduledByHour, fleetChartDay, type StudioVehiclesFile } from '../../../../shared/studioVehicles';
import { SPARKLINE_HOURS } from '../../../../shared/config';

// Hourly scheduled figures (buses at half past each clock hour, per row's period): Fleet reads the current
// hour while Time is Now, and keeps the period figure otherwise (a picked time of day, or an older file).
const g = (routes: string[], modes: number[], scheduled: number, scheduledByHour?: Record<number, number>) =>
  ({ routes, modes, scheduled, implied: scheduled, runningMin: 60, layoverMin: null, atTarget: {}, ...(scheduledByHour ? { scheduledByHour } : {}) });
const file = {
  slug: 'x', feed: 'f.zip', referenceDate: '20261202',
  periods: {
    midday: [g(['1'], [1], 79, { 9: 70, 10: 75 }), g(['7'], [3], 100, { 9: 90, 10: 95 })],
    evening: [g(['1'], [1], 78, { 19: 60 }), g(['7'], [3], 80, { 19: 70 })],
    overnight: [g(['7'], [3], 10, { 3: 6, 5: 4 })],
  },
  days: { Saturday: { midday: [g(['7'], [3], 50, { 9: 40 })] } },
} as unknown as StudioVehiclesFile;
const olderFile = {
  slug: 'x', feed: 'f.zip', referenceDate: '20261202',
  periods: { midday: [g(['1'], [1], 79), g(['7'], [3], 100)] },
} as unknown as StudioVehiclesFile;

describe('Fleet scheduled vehicles by hour', () => {
  it('adds the groups\' hourly figures for the period an hour falls in, per day type', () => {
    expect(agencyScheduledAtHour(file, 'Weekday', 9)).toBe(160);
    expect(agencyScheduledAtHour(file, 'Weekday', 19)).toBe(130);
    expect(agencyScheduledAtHour(file, 'Saturday', 9)).toBe(40);
    expect(agencyScheduledAtHour(file, 'Weekday', 11)).toBeNull();
    expect(agencyScheduledAtHour(olderFile, 'Weekday', 9)).toBeNull();
  });

  it('reads the chart\'s hours, 5 AM from the overnight row\'s clock hour 5', () => {
    const byHour = agencyScheduledByHour(file);
    // Object keys come back in numeric order, not the chart's display order, so compare the same hours sorted.
    expect(Object.keys(byHour).map(Number).sort((a, b) => a - b)).toEqual([...SPARKLINE_HOURS].sort((a, b) => a - b));
    expect(byHour[9]).toBe(160);
    expect(byHour[27]).toBe(6);
    expect(byHour[5]).toBe(4);
    expect(byHour[12]).toBeNull();
  });

  it('splits an hour\'s buses by mode, and stays null where the file cannot be split', () => {
    expect(fleetByModeAtHour(file, 'midday', 9)).toEqual([{ mode: 1, scheduled: 70 }, { mode: 3, scheduled: 90 }]);
    // A clock hour past midnight wraps to its clock hour, as agencyScheduledAtHour reads it.
    expect(fleetByModeAtHour(file, 'midday', 33)).toEqual([{ mode: 1, scheduled: 70 }, { mode: 3, scheduled: 90 }]);
    expect(fleetByModeAtHour(olderFile, 'midday', 9)).toBeNull();
  });

  it('reads one mode\'s chart hours, null where the file has no hourly figure for that hour', () => {
    const byHour = modeScheduledByHour(file, 3);
    expect(Object.keys(byHour).map(Number).sort((a, b) => a - b)).toEqual([...SPARKLINE_HOURS].sort((a, b) => a - b));
    expect(byHour[9]).toBe(90);
    expect(byHour[19]).toBe(70);
    expect(byHour[27]).toBe(6);
    expect(byHour[12]).toBeNull();
    expect(modeScheduledByHour(olderFile, 3)[9]).toBeNull();
  });

  it('uses the current hour while Time is Now, and the period figure otherwise, exactly as before', () => {
    const now = { day: 'Weekday' as const, period: 'midday' as const, clockHour: 9 };
    expect(scheduledNowFigures(file, now, true)).toEqual({ hour: 9, byModeHour: 9, total: 160, byMode: [{ mode: 1, scheduled: 70 }, { mode: 3, scheduled: 90 }] });
    expect(scheduledNowFigures(file, now, false)).toEqual({ total: 179, byMode: [{ mode: 1, scheduled: 79 }, { mode: 3, scheduled: 100 }] });
    // An older file has no hourly figures: Now keeps the period figure too.
    expect(scheduledNowFigures(olderFile, now, true)).toEqual({ total: 179, byMode: [{ mode: 1, scheduled: 79 }, { mode: 3, scheduled: 100 }] });
  });

  // CIV-6391: the files carry Saturday and Sunday counts (CIV-5234), so a weekend's Now reads that day's own figures.
  it('reads a Saturday or Sunday from that day\'s own counts, and none where the file has no such day', () => {
    expect(scheduledNowFigures(file, { day: 'Saturday', period: 'midday', clockHour: 9 }, true)).toEqual({ hour: 9, byModeHour: 9, total: 40, byMode: [{ mode: 3, scheduled: 40 }] });
    expect(scheduledNowFigures(file, { day: 'Saturday', period: 'midday', clockHour: 9 }, false)).toEqual({ total: 50, byMode: [{ mode: 3, scheduled: 50 }] });
    expect(scheduledNowFigures(file, { day: 'Sunday', period: 'midday', clockHour: 9 }, true)).toEqual({ total: null, byMode: null });
    expect(scheduledNowFigures(olderFile, { day: 'Saturday', period: 'midday', clockHour: 9 }, true)).toEqual({ total: null, byMode: null });
    expect(scheduledNowFigures(file, null, true)).toEqual({ total: null, byMode: null });
  });
  // CIV-6391: the chart and its line read the same service day as the table, and Weekday only for a file without that day.
  it('the chart reads the service day where the file has it, else Weekday', () => {
    expect(fleetChartDay(file, 'Saturday')).toBe('Saturday');
    expect(fleetChartDay(file, 'Sunday')).toBe('Weekday');
    expect(fleetChartDay(olderFile, 'Saturday')).toBe('Weekday');
    expect(modeScheduledByPeriod(file, 3, 'Saturday').midday).toBe(50);
    expect(modeScheduledByHour(file, 3, 'Saturday')[9]).toBe(40);
    expect(agencyScheduledByHour(file, 'Saturday')[9]).toBe(40);
  });
});
