/**
 * Live's weekly figures leave out days with bad recordings, and every answer that gives them names those days in the
 * Live pages' own words ("Excluding Nov 27"): route_reliability (one route and the ranking), route_bunching, and the
 * Speed answers. Nothing is said when every day counted.
 */
import { describe, expect, it, vi } from 'vitest';
import type { LiveV3, WeekMetrics } from '../shared/liveDashboard';
import { routeBunching, routeReliability } from '../shared/liveReliability';
import { slimRanking, type LiveReader } from './liveData';
import { leftOutDaysOf } from './liveTools';
import { speedNetworkFile, type SpeedFile } from '../shared/liveSpeed';

describe('the days left out, in the shared words', () => {
  it('names both weeks, this week first, as the week table does', () => {
    expect(leftOutDaysOf({ thisWeek: ['2026-10-11'], lastWeek: ['2026-10-04'] })).toEqual({ leftOutDays: 'Excluding Oct 11 and Oct 4' });
    expect(leftOutDaysOf({ thisWeek: ['2026-11-27'], lastWeek: [] })).toEqual({ leftOutDays: 'Excluding Nov 27' });
  });
  it('says nothing when every day counted, or the file predates the days', () => {
    expect(leftOutDaysOf({ thisWeek: [], lastWeek: [] })).toEqual({});
    expect(leftOutDaysOf(undefined)).toEqual({});
    expect(leftOutDaysOf(null)).toEqual({});
  });
  it('speed names its window days as one list, the same words', () => {
    expect(leftOutDaysOf(['2026-10-14', '2026-10-13'])).toEqual({ leftOutDays: 'Excluding Oct 13, 14' });
    expect(leftOutDaysOf([])).toEqual({});
    expect(leftOutDaysOf(undefined)).toEqual({});
  });
});

// A route summary like shared/liveReliability.test.ts, with one bad day left out of this week.
const week = (dates: string[], healthyDates: string[]): WeekMetrics => ({
  days: dates.length, dates, healthyDates, late: { share: 0.165, n: 500 },
  tripTime: { n: 400, scheduledMin: 20.8, typicalMin: 23.47, overMin: 2.7 }, extraWait: { minutes: 1.12, gaps: 300 },
  bunching: { share: 0.262, gaps: 7000, bunched: 0.168, gapped: 0.094 }, delivered: { share: 0.996, seen: 705, notSeen: 3, unknown: 0 },
});
const v3WithLeftOut = {
  window: { days: 15, dates: ['2026-11-02', '2026-11-10'], requestedDays: 15, goodDates: ['2026-11-02', '2026-11-10'] },
  directionLabels: { 0: 'Southbound', 1: 'Northbound' },
  weekly: { minHealthyDays: 4, health: [], comparable: true, thisWeek: week(['2026-11-09', '2026-11-10'], ['2026-11-10']), lastWeek: week(['2026-11-02'], ['2026-11-02']) },
  bands: { all: { stops: [] } },
  bunching: [],
} as unknown as LiveV3;

describe('a route file carries its left-out days', () => {
  it('reliability and bunching carry the days each week left out', () => {
    expect(routeReliability(v3WithLeftOut).leftOut).toEqual({ thisWeek: ['2026-11-09'], lastWeek: [] });
    expect(routeBunching(v3WithLeftOut).leftOut).toEqual({ thisWeek: ['2026-11-09'], lastWeek: [] });
  });
  it('nothing is carried when every day counted', () => {
    const allGood = { ...v3WithLeftOut, weekly: { ...v3WithLeftOut.weekly, thisWeek: week(['2026-11-10'], ['2026-11-10']) } } as unknown as LiveV3;
    expect(routeReliability(allGood).leftOut).toBeUndefined();
    expect(routeBunching(allGood).leftOut).toBeUndefined();
  });
});

describe('the ranking keeps the days every route left out', () => {
  const summary = (weekly: unknown) => ({ generatedAt: '2026-12-04T00:00:00Z', covered: [], held: [], weekly, routes: [{ route: '7' }] }) as never;
  it('slimRanking carries leftOutEverywhere, and omits it without one', () => {
    const leftOutEverywhere = { thisWeek: ['2026-11-27'], lastWeek: ['2026-11-20'] };
    expect(slimRanking(summary({ leftOutEverywhere })).weekly).toEqual({ leftOutEverywhere });
    expect(slimRanking(summary({})).weekly).toBeUndefined();
    expect(slimRanking(summary(null)).weekly).toBeUndefined();
  });
});

describe('the network Speed file carries the days every route left out', () => {
  const file = (route: string, leftOutDates?: string[]): SpeedFile => ({ schema: 1, agency: 'ttc', route, generatedAt: '2026-12-04T00:00:00Z', timeZone: 'America/Toronto', dates: ['2026-11-23'], ...(leftOutDates ? { leftOutDates } : {}), directionLabels: {}, stretches: [{ fromStopId: 'a', toStopId: 'b', directionId: 0 }] }) as unknown as SpeedFile;
  it('keeps only the days all its routes left out', () => {
    expect(speedNetworkFile('ttc', [file('7', ['2026-11-27', '2026-11-28']), file('29', ['2026-11-27'])], undefined, '2026-12-04T00:00:00Z').leftOutDates).toEqual(['2026-11-27']);
  });
  it('says nothing when no day was left out by all, or a route file predates the days', () => {
    expect(speedNetworkFile('ttc', [file('7', ['2026-11-27']), file('29', ['2026-11-28'])], undefined, '2026-12-04T00:00:00Z').leftOutDates).toBeUndefined();
    expect(speedNetworkFile('ttc', [file('7', ['2026-11-27']), file('29')], undefined, '2026-12-04T00:00:00Z').leftOutDates).toBeUndefined();
    expect(speedNetworkFile('ttc', [file('7', []), file('29', [])], undefined, '2026-12-04T00:00:00Z').leftOutDates).toBeUndefined();
  });
});

// The handlers, with a reader whose files carry left-out days.
const agency = { slug: 'ttc', name: 'Toronto Transit Commission' };
const reader: LiveReader = {
  manifest: async slug => ({ agency: slug, thisWeek: { from: '2026-11-23', to: '2026-11-29' }, lastWeek: { from: '2026-11-16', to: '2026-11-22' }, routes: ['7'] }),
  ranking: async () => ({ generatedAt: '2026-12-04T00:00:00Z', covered: [], held: [], weekly: { leftOutEverywhere: { thisWeek: ['2026-11-27'], lastWeek: [] } }, routes: [{ route: '7', titleLabel: '7 Bathurst', lateShare: 0.1, lateN: 100, lateLastWeek: 0.09, bunchingShare: null, bunchedShare: null, gappedShare: null, deliveredShare: null }] }) as never,
  route: async () => ({
    routeTitle: '7 Bathurst',
    reliability: { bands: {}, directions: {}, weeksComparable: true, leftOut: { thisWeek: ['2026-11-27'], lastWeek: ['2026-11-20'] } },
    bunching: { bands: {}, leftOut: { thisWeek: ['2026-11-27'], lastWeek: [] } },
  }) as never,
  coverage: async () => null,
};
vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  publicAgencies: async () => [agency],
  findAgency: async () => agency,
}));
vi.mock('./liveData', async orig => ({
  ...(await orig<typeof import('./liveData')>()),
  liveReader: () => reader,
}));

const { liveHandlers } = await import('./liveTools');

describe('the weekly answers name their left-out days', () => {
  it('route_reliability for one route', async () => {
    const res = await liveHandlers.route_reliability({ agency: 'Toronto Transit Commission', route: '7' }) as { leftOutDays?: string };
    expect(res.leftOutDays).toBe('Excluding Nov 27 and Nov 20');
  });
  it('route_bunching', async () => {
    const res = await liveHandlers.route_bunching({ agency: 'Toronto Transit Commission', route: '7' }) as { leftOutDays?: string };
    expect(res.leftOutDays).toBe('Excluding Nov 27');
  });
  it('the ranking names the days every route left out', async () => {
    const res = await liveHandlers.route_reliability({ agency: 'Toronto Transit Commission' }) as { leftOutDays?: string };
    expect(res.leftOutDays).toBe('Excluding Nov 27');
  });
});
