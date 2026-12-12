/**
 * Transit-Atlas/Atlas-Internal#1538 (CIV-5196): compare_agencies once read TTC "177 of the 176" routes running (101%). A route
 * meeting the bar is now counted only among the routes running, in both counts (meetingFromRoutes for compare_agencies and
 * routes_at_frequency, countRankEntries for rank_agencies), and a share over 100% throws.
 */
import { describe, expect, it } from 'vitest';
import { sharePercent } from './rankCounts';
import { runTool, toolCallResult } from './rpc';
import { meetingFromRoutes } from './atlasData/routes';
import type { RouteSummary } from '../shared/mcpStore';

const route = (name: string, waitMinutes: number | null, wait: number | null): RouteSummary => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], span: null, bounds: null,
  figures: { midday: { period: 'Midday', hours: '9 AM–3 PM', waitMinutes, shown: 'x', filter: { wait, breaks: 0 } } } } as unknown as RouteSummary);

describe('a share never passes 100% (#1538)', () => {
  it('a route with no figure in the period is not counted as meeting the bar', () => {
    const m = meetingFromRoutes([route('a', 10, 10), route('b', null, 10)], 'midday', 15);
    expect(m.routesRunningInPeriod).toBe(1);
    expect(m.meeting.map(f => f.route)).toEqual(['a']);
  });
  it('sharePercent throws past 100%, as the tool\'s normal error', async () => {
    expect(sharePercent(176, 176)).toBe(100);
    expect(sharePercent(0, 0)).toBeNull();
    expect(() => sharePercent(177, 176)).toThrow(/^Atlas couldn't answer: its counts disagree/);
    const out = await runTool(() => sharePercent(177, 176), {});
    expect(out.ok).toBe(false);
    expect(toolCallResult(out)).toMatchObject({ isError: true });
  });
});
