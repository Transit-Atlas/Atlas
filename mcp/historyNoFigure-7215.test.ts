/**
 * CIV-7215 (#2264): network_history said a route was running, or had "no service", where History only lacks a figure.
 * Only a part of the day History recorded with no trips is "no service"; a blank or limited one is "no figure".
 */
import { describe, expect, it } from 'vitest';
import { PERIOD_KEYS } from '../shared/config';
import type { HistoryNetwork, NetworkCell } from '../shared/historyNetwork';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { networkYears } from './atlasData/history';

/** A day with one midday cell, and a steady morning so the day always holds a figure. */
const day = (midday: NetworkCell) => ({ Weekday: PERIOD_KEYS.map(k => (k === 'midday' ? midday : k === 'amPeak' ? 30 : null)) });
const net = (before: NetworkCell[], after: NetworkCell[], names = before.map((_, i) => String(i + 1))): HistoryNetwork => ({
  v: 1, years: [2020, 2021], routes: names.map(n => [n, null]),
  byYear: { 2020: before.map((c, i) => [i, null, day(c)]), 2021: after.map((c, i) => [i, null, day(c)]) },
});
const midday = (n: HistoryNetwork) => networkYears(n, 'Weekday', 'midday', 15) as Array<{ routesMeeting: number; routesWithFrequency: number; sincePreviousYear?: Record<string, string[]> }>;

describe('network_history: no service or no figure', () => {
  it('counts only the routes with a figure', () => {
    expect(midday(net([10, 60, 'limited', null, 'none'], [10, 60, 10, 10, 10])).map(y => y.routesWithFrequency)).toEqual([2, 5]);
  });
  it('says "no service the year before" only where no trips were recorded', () => {
    expect(midday(net([10, 60, 'limited', null, 'none'], [10, 10, 10, 10, 10]))[1].sincePreviousYear).toEqual({
      nowMeeting: ['2'], noLongerMeeting: [], meetingButNoServiceYearBefore: ['5'], meetingButNoFigureYearBefore: ['3', '4'],
    });
  });
  it('and the same for a route that stops meeting it', () => {
    expect(midday(net([10, 10, 10, 10, 10], [10, 60, 'limited', null, 'none']))[1].sincePreviousYear).toEqual({
      nowMeeting: [], noLongerMeeting: ['2'], metYearBeforeButNoServiceThisYear: ['5'], metYearBeforeButNoFigureThisYear: ['3', '4'],
    });
  });
  it('two routes sharing a name had no service only when both did', () => {
    expect(midday(net([10, 10], ['none', null], ['A', 'A']))[1].sincePreviousYear).toMatchObject({ metYearBeforeButNoFigureThisYear: ['A', 'A'] });
    expect(midday(net([10, 10], ['none', 'none'], ['A', 'A']))[1].sincePreviousYear).toMatchObject({ metYearBeforeButNoServiceThisYear: ['A', 'A'] });
  });
  it('a year with only limited readings has no figures, not zero routes', () => {
    const n = net([10], [10]);
    n.byYear[2020] = [[0, null, { Weekday: PERIOD_KEYS.map(() => 'limited' as const) }]];
    expect(networkYears(n, 'Weekday', 'midday', 15)[0]).toEqual({ year: 2020, figures: 'none for Weekday' });
  });
  it("the note never calls the count routes running, and says a higher count isn't more service", () => {
    expect(MCP_ANSWER_NOTES.networkHistory).not.toMatch(/routesRunning/);
    expect(MCP_ANSWER_NOTES.networkHistory).toMatch(/never call it the number of routes running/);
    expect(MCP_ANSWER_NOTES.networkHistory).toMatch(/they may still have run, so it is neither a cut nor an addition/);
    expect(MCP_ANSWER_NOTES.networkHistory).toMatch(/doesn't by itself mean more or less service/);
  });
});
