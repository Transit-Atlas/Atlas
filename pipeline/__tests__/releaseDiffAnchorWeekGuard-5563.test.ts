// CIV-5563 guard: a line lost from the new output that has trips in the anchor week (the week after the run date) never passes as
// plain (yellow) by any pass. WSF's six central routes ran Dec 8-26 and ended before the January week the output was read at, so the
// gate passed them as "own end, before the feed ends" and let the live map lose them.
import { describe, expect, it } from 'vitest';
import {
  acceptNewPeriod, acceptRecordedNewPeriod, acceptRecordedSameSeason, acceptRecordedSameWeek, acceptSameSeason, acceptSameWeekDrop,
  evaluateAgency, linesWithAnchorWeekTrips, lostLines, seasonalPause, type ArtifactSummary,
} from '../releaseDiff.js';

const TODAY = '20261213';
const summary = (lines: string[], extra: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
  counts: { stops: 1000, stopPoints: 1000, routes: lines.length, lines: lines.length },
  modes: ['Ferry'], contentHash: lines.join(), routeSignatures: lines.map(l => `${l}|0,0|1,1`),
  lineRouteIds: Object.fromEntries(lines.map(l => [l, [`r${l}`]])),
  weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
  ...extra,
});
const SERVICE = { start: '20261208', end: '20270131', calendarEnd: '20270131' };
const ended = { r2: { end: '20261226', service: 'one-day' } };
const live = summary(['1', '2', '3']);

describe('a lost line with trips in the anchor week is never a plain pass (CIV-5563)', () => {
  it('without the anchor-week list, a line ending before the feed does still passes as its own end (unchanged)', () => {
    const lost = lostLines(live, summary(['1', '3'], { endedRoutes: ended }), SERVICE);
    expect(lost.map(l => l.pass)).toEqual(['own-end']);
  });

  it('with the anchor week list, the same line has no pass, so line-lost is red', () => {
    const next = summary(['1', '3'], { endedRoutes: ended, anchorWeekRoutes: ['r2'] });
    const lost = lostLines(live, next, SERVICE);
    expect(lost).toHaveLength(1);
    expect(lost[0].pass).toBeUndefined();
    expect(lost[0].text).toContain('has trips in the anchor week');
    const flags = evaluateAgency({ slug: 'wsf', live, next, service: SERVICE, allowMissingLive: false }, [], TODAY);
    expect(flags.filter(f => f.flag === 'line-lost').map(f => f.level)).toEqual(['red']);
  });

  it('a line that "resumes later" is not a seasonal pause when it runs in the anchor week', () => {
    const next = summary(['1', '3'], { resumingRoutes: { r2: '20270201' }, anchorWeekRoutes: ['r2'] });
    expect(seasonalPause(live, next, '20270301', TODAY)).toBeNull();
    expect(lostLines(live, next, SERVICE)).toHaveLength(1);
    expect(seasonalPause(live, { ...next, anchorWeekRoutes: [] }, '20270301', TODAY)).not.toBeNull();
  });

  it('every other pass (ended live feed, seasonal line) is withheld too', () => {
    const ids = { anchorWeekRoutes: ['r2'] };
    const endedFirst = lostLines({ ...live, routeLastDates: { r2: '20261101' } }, summary(['1', '3'], ids), { ...SERVICE, liveFeedExpiry: '20261001', start: '20261208' });
    expect(endedFirst.map(l => l.pass)).toEqual([undefined]);
    const seasonal = lostLines({ ...live, routeLastDates: { r2: '20260801' } }, summary(['1', '3'], ids), { ...SERVICE, liveFeedExpiry: '20261201', start: '20261208' });
    expect(seasonal.map(l => l.pass)).toEqual([undefined]);
  });

  it('only a rename still passes: the line is on the map under its new name', () => {
    const l = summary(['1', '3'], { lineLongNames: { '2': 'A - B' } });
    const liveNamed = { ...live, lineLongNames: { '2': 'A - B' } };
    const next = summary(['1', '3', '2x'], { anchorWeekRoutes: ['r2'], lineLongNames: { '2x': '2x - A - B' }, routeSignatures: ['1|0,0|1,1', '3|0,0|1,1', '2x|0,0|1,1'] });
    expect(l).toBeTruthy();
    expect(linesWithAnchorWeekTrips(liveNamed, next).has('2')).toBe(true);
    expect(lostLines(liveNamed, next, SERVICE).map(x => x.pass)).toEqual(['renamed']);
  });

  it('no accept pass turns a red line-lost yellow, whatever the agency recorded', () => {
    const next = summary(['1', '3'], { endedRoutes: ended, anchorWeekRoutes: ['r2'] });
    const flags = evaluateAgency({ slug: 'wsf', live, next, service: SERVICE, allowMissingLive: false }, [], TODAY);
    const lineLost = (fs: typeof flags) => fs.filter(f => f.flag === 'line-lost').map(f => f.level);
    expect(lineLost(flags)).toEqual(['red']);
    const agencies = [{ slug: 'wsf', lastRefreshedAt: 'r', sameSeasonMatch: { feed: 'f', readAt: '20251213', refreshedAt: 'r' }, newPeriodMatch: { live: 'a', next: 'b', refreshedAt: 'r' }, sameWeekDrop: undefined }];
    const counts = next.counts;
    const passes = [
      acceptSameSeason(flags, 'wsf', { feed: 'f', readAt: '20251213' }),
      acceptNewPeriod(flags, 'wsf', { live: 'a', next: 'b' }),
      acceptRecordedSameSeason(flags, agencies),
      acceptRecordedNewPeriod(flags, agencies),
      acceptSameWeekDrop(flags, 'wsf', { feed: 'f', weekStart: '20270111', counts }, counts),
      acceptRecordedSameWeek(flags, [{ slug: 'wsf', sameWeekDrop: { feed: 'f', weekStart: '20270111', counts, forCounts: counts } }], () => counts),
    ];
    for (const out of passes) expect(lineLost(out)).toEqual(['red']);
  });
});
