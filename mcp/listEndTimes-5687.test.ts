/**
 * CIV-5687 (Atlas-Internal#1767), TTC Saturday Late in routes_at_frequency: Line 1 gave one direction's end time as the route's,
 * and the 501 (every 8 min until after 1 AM, a 45 min wait once the time after its last trip counts) was in none of the lists.
 */
import { describe, expect, it } from 'vitest';
import { timeRange } from '../shared/timeText';
import type { PeriodFigure, RouteSummary } from '../shared/mcpStore';
import { scheduleRow, scheduleWithEveryEnd, startsOrEndsPartway } from './atlasData/figures';
import { meetingFromRoutes } from './atlasData/routes';

const late = (s: string | null) => scheduleWithEveryEnd(s, 'late');
const at = (h: number, m: number) => h * 60 + m;

describe('a list row gives every direction\'s end (CIV-5687)', () => {
  it('joins directions that run alike and end apart', () => {
    expect(late('to Vaughan: Every 5 min from 11 PM to 1:51 AM; to Finch: Every 5 min from 11 PM to 1:43 AM')).toBe(`Every 5 min from 11 PM until ${timeRange(at(25, 43), at(25, 51))}`);
    expect(late('A: Every 5 min from 11 PM to 11:50 PM; B: Every 5 min from 11 PM to 12:10 AM')).toBe(`Every 5 min from 11 PM until ${timeRange(at(23, 50), at(24, 10))}`);
  });
  it('leaves anything else to the list\'s own words', () => {
    expect(late('A: Every 5 min from 11 PM to 1:51 AM; B: Every 10 min from 11 PM to 1:43 AM')).toBeNull();
    expect(late('A: Every 14 min from 11 PM to 12:25 AM, then every 30 min to 1:52 AM; B: Every 14 min from 11 PM to 1:12 AM')).toBeNull();
    expect(late('A: Every 5 min from 11 PM to 1:51 AM; B: Irregular')).toBeNull();
    expect(late('Every 5 min from 11 PM to 1:51 AM')).toBeNull();
    expect(late(null)).toBeNull();
  });
  it('the row leads with it, and falls back where the data has none', () => {
    expect(scheduleRow({ shown: 'every 5 min until 1:43 AM', waitMinutes: 5, schedule: 'X' }, 'late').schedule).toBe('X');
    expect(scheduleRow({ shown: 'every 5 min until 1:43 AM', waitMinutes: 5 }, 'late').schedule).toBe('Every 5 min from 11 PM to 1:43 AM');
  });
});

describe('a route that meets the frequency for only part of the period is named (CIV-5687)', () => {
  const route = (name: string, f: Partial<PeriodFigure>) => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], figures: { late: { period: 'Late', hours: '', waitMinutes: null, shown: '', ...f } } }) as unknown as RouteSummary;
  const all = [
    route('501', { shown: 'every 8 min until 1:15 AM', waitMinutes: 45, filter: { wait: 45, breaks: 0 } }),
    route('501 Sunday', { shown: 'every 5–10 min', waitMinutes: 47, filter: { wait: 47, breaks: 0 }, meaning: 'Atlas grades this part of the day as every 47 min, not by the trips that run: service starts or stops partway through it' }),
    route('meets', { shown: 'every 8 min', waitMinutes: 8, filter: { wait: 8, breaks: 0 } }),
    route('slower part', { shown: 'every 7–23 min', waitMinutes: 23, filter: { wait: 23, breaks: 0 } }),
    route('slower', { shown: 'every 20 min until 1 AM', waitMinutes: 60, filter: { wait: 60, breaks: 0 } }),
  ];
  it('in its own list, never as meeting it', () => {
    const r = meetingFromRoutes(all, 'late', 10);
    expect(r.partOfPeriod.map(m => m.route)).toEqual(['501', '501 Sunday']);
    expect(r.meeting.map(m => m.route)).toEqual(['meets']);
    expect(r.leftOut).toEqual([]);
  });
  it('reads a wait to the period\'s edge from the words or their meaning', () => {
    expect(startsOrEndsPartway({ shown: 'every 15 min until 12:53 AM, then every 30 min', waitMinutes: 30 })).toBe(false);
  });
});
