/**
 * Transit-Atlas/Atlas-Internal#1628 (CIV-5269): route_history's today row read TTC 29 AM peak "every 8" (its shared stretch's
 * typical wait) beside History's "every 8–16", and a streetcar's change said "between buses".
 */
import { describe, expect, it } from 'vitest';
import { todayHistoryCell, todayHistoryMinutes, todayTrunk } from './atlasData/history';
import { changeOf } from './atlasData/historyDates';
import { vehiclesWordForLabels } from '../shared/modeVehicles';
import type { PeriodFigure } from '../shared/mcpStore';

const fig = (shown: string, waitMinutes: number | null): PeriodFigure => ({ period: 'AM peak', hours: '6–9 AM', waitMinutes, shown, filter: { wait: waitMinutes } } as unknown as PeriodFigure);
const cell = (minutes: number) => ({ text: `every ${minutes} min`, minutes, trunk: null, none: false, doubtful: false });

describe("today's row reads as History's rows do (#1628)", () => {
  it('a range whose typical wait is its fast end reads the whole range, its slow end the figure', () => {
    const f = fig('every 8–16 min', 8);
    expect(todayHistoryMinutes(f)).toBe(16);
    expect(todayTrunk(f)).toBe(8);
    expect(todayHistoryCell(f)).toBe('every 8–16 min');
  });
  it('one number and a range already read at its slow end are unchanged', () => {
    expect(todayHistoryCell(fig('every 8 min', 8))).toBe('every 8 min');
    expect(todayHistoryMinutes(fig('every 5–10 min', 10))).toBe(10);
    expect(todayHistoryMinutes(fig('no service', null))).toBeNull();
  });
});

describe("a change names the route's own vehicles (#1628)", () => {
  it('a streetcar is "between streetcars", from the shared mode words', () => {
    expect(changeOf(cell(6), cell(13), vehiclesWordForLabels(['Streetcar'])).change).toBe('less often: 7 min longer between streetcars.');
  });
  it('an unknown mode is "between vehicles"', () => {
    expect(changeOf(cell(10), cell(8)).change).toBe('more often: 2 min shorter between vehicles.');
  });
});
