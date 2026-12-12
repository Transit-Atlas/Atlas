/**
 * Transit-Atlas/Atlas-Internal#1601 (CIV-5170): route_history's comparison cited a TTC 504 "main stretch every 4 min" in Oct 2015
 * whose row reads "every 5 min": the stored stretch was too close to the wait for the one range rule to show it. A main stretch
 * now counts only where its row shows it, and today's row carries the stretch its route list shows ("every 5–10 min").
 */
import { describe, expect, it } from 'vitest';
import { shownMainStretch, todayHistoryCell, todayTrunk } from './atlasData/history';
import { frequencyShown } from '../shared/frequencyDisplay';
import type { PeriodFigure } from '../shared/mcpStore';

const fig = (shown: string, waitMinutes: number | null): PeriodFigure => ({ period: 'Midday', hours: '9 AM–3 PM', waitMinutes, shown, filter: { wait: waitMinutes } } as unknown as PeriodFigure);

describe("a comparison's main stretch is one its rows show (#1601)", () => {
  it('a stored stretch counts only where the range rule shows it', () => {
    expect(frequencyShown(4, 5)?.top ?? null).toBeNull();
    expect(shownMainStretch(4, 5)).toBeNull();
    expect(shownMainStretch(5, 10)).toBe(5);
    expect(shownMainStretch(null, 10)).toBeNull();
    expect(shownMainStretch(10, 10)).toBeNull();
  });

  it("today's row gives the stretch its route list shows, and shows it", () => {
    expect(todayTrunk(fig('every 5–10 min', 10))).toBe(5);
    expect(todayTrunk(fig('every 10 min', 10))).toBeNull();
    expect(todayTrunk(fig('no service', null))).toBeNull();
    expect(todayHistoryCell(fig('every 5–10 min', 10))).toBe('every 5–10 min');
    expect(todayHistoryCell(fig('every 10 min', 10))).toBe('every 10 min');
  });
});
