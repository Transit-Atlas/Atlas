import { describe, it, expect } from 'vitest';
import { routeFilterHeadway } from '../../../shared/routeHeadwayFilter';
import { compareSideListText, hasDirectionPeriodService, routeCardDisplayHeadway, routeListDisplayHeadway } from '../../../shared/effectiveHeadway';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

describe('route filter headway and card display', () => {
  const base: ShapeProperties = {
    routeId: '1',
    directionId: 0,
    tier: '10',
    headway: 10,
    routeShortName: '510',
    routeLongName: 'Spadina',
  };

  it('uses period-specific headway when period is set', () => {
    const p = {
      ...base,
      headway: 10,
      headwayByPeriod: { midday: 10, pmPeak: 6 },
    } as ShapeProperties;
    expect(routeFilterHeadway(p, 'midday')).toBe(10);
    expect(routeFilterHeadway(p, 'pmPeak')).toBe(6);
  });

  it('does not expose clustered period gaps from limited-service branches', () => {
    const p = {
      ...base,
      tier: 'span',
      headway: null,
      headwayByPeriod: { midday: 2, pmPeak: 1 },
      headwayByHour: { 13: 2, 15: 1 },
    } as ShapeProperties;

    expect(routeCardDisplayHeadway(p, 'midday')).toBeNull();
    expect(routeListDisplayHeadway([p], 'midday')).toBeNull();
  });

  it('does not show a regular cadence for a sparse infrequent branch', () => {
    const p = {
      ...base,
      tier: 'infrequent',
      headway: 43,
      headwayByPeriod: { amPeak: 43 },
      maxGapByPeriod: { amPeak: 70 },
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'amPeak')).toBeNull();
  });

  it('shows the branch cadence while the filter keeps using the route-wide metric', () => {
    const p = {
      ...base,
      headway: 5,
      headwayByPeriod: { midday: 6 },
      worstDirectionHeadwayByPeriod: { midday: 8 },
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'midday')).toBe(6);
    expect(routeFilterHeadway(p, 'midday')).toBe(8);
  });

  it('shows the branch cadence but filters on the worst direction, never the headsign trunk (#564, owner rule)', () => {
    const p = {
      ...base,
      headway: 9,
      headwayByPeriod: { midday: 9 },
      worstDirectionHeadwayByPeriod: { midday: 22 },
      headsignMinStopHeadwayByPeriod: { midday: 4 },
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'midday')).toBe(9);
    expect(routeFilterHeadway(p, 'midday')).toBe(22);
  });

  it('keeps the active period cadence for display while filtering unsustained data conservatively', () => {
    const p = {
      ...base,
      headway: 10,
      headwayByPeriod: { midday: 2 },
      headwayByPeriodSustained: { midday: false },
    } as ShapeProperties;

    expect(routeCardDisplayHeadway(p, 'midday')).toBe(2);
    expect(routeListDisplayHeadway([p], 'midday')).toBe(2);
    // Without a full-window coverage value, the filter must not treat the median as
    // sustained service. The card still shows the active cadence above.
    expect(routeFilterHeadway(p, 'midday')).toBeNull();
  });

  it('does not let an unsustained legacy median create service without coverage data', () => {
    const p = {
      ...base,
      headwayByPeriod: { overnight: 10 },
      headwayByPeriodSustained: { overnight: false },
    } as ShapeProperties;

    expect(routeFilterHeadway(p, 'overnight')).toBeNull();
  });

  it('does not show a false composite 2-minute branch when route-level service is 12 minutes', () => {
    const p = {
      ...base,
      headway: 3,
      headwayByPeriod: { midday: 2 },
      worstDirectionHeadway: 12,
      worstDirectionHeadwayByPeriod: { midday: 12 },
      headwayByPeriodSustained: { midday: true },
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'midday')).toBe(2);
    expect(routeFilterHeadway(p, 'midday')).toBe(12);
  });

  it('falls back to all-day headway when period is all', () => {
    const p = {
      ...base,
      headway: 10,
      worstDirectionHeadway: 12,
      headwayByPeriod: { pmPeak: 6 },
    } as ShapeProperties;
    expect(routeFilterHeadway(p, 'all')).toBe(12);
  });

  it('keeps the TTC 900 display metric consistent across route cards and lists', () => {
    const p = {
      ...base,
      routeId: '900',
      routeShortName: '900',
      routeLongName: 'Airport Express',
      headway: 9,
      headwayByPeriod: { pmPeak: 9 },
      minStopHeadway: 1,
      minStopHeadwayByPeriod: { pmPeak: 1 },
      worstDirectionHeadway: 9,
    } as ShapeProperties;

    // #180/#181: agency and Recent routes use the same display projection as the route card.
    expect(routeCardDisplayHeadway(p, 'pmPeak')).toBe(9);
    expect(routeCardDisplayHeadway(p, 'all')).toBe(9);
    // #314: minStopHeadway no longer drives the filter metric on its own -- with no
    // worstDirectionHeadwayByPeriod present, the filter falls back to this branch's own
    // period headway, not the best qualifying stop.
    expect(routeFilterHeadway(p, 'pmPeak')).toBe(9);
    expect(routeFilterHeadway(p, 'all')).toBe(9);
  });

  it('uses the best active-period display cadence across branches of one direction', () => {
    const slower = { ...base, headway: 9, headwayByPeriod: { pmPeak: 9 } } as ShapeProperties;
    const faster = { ...base, headway: 3, headwayByPeriod: { pmPeak: 3 } } as ShapeProperties;
    expect(routeListDisplayHeadway([slower, faster], 'pmPeak')).toBe(3);
  });

  it('keeps list aggregation separate from the filter metric', () => {
    const p = {
      ...base,
      headway: 9,
      headwayByPeriod: { pmPeak: 9 },
      minStopHeadwayByPeriod: { pmPeak: 1 },
    } as ShapeProperties;
    expect(routeListDisplayHeadway([p], 'pmPeak')).toBe(9);
  });

  it('agency list metric matches route card for TTC 900 (issue #180)', () => {
    const outbound = {
      ...base,
      routeId: '900',
      routeShortName: '900',
      directionId: 0,
      headway: 9,
      headwayByPeriod: { pmPeak: 9 },
      minStopHeadway: 9,
      minStopHeadwayByPeriod: { pmPeak: 9 },
    } as ShapeProperties;
    const inbound = {
      ...base,
      routeId: '900',
      routeShortName: '900',
      directionId: 1,
      headway: 9,
      headwayByPeriod: { pmPeak: 9 },
      minStopHeadway: 1,
      minStopHeadwayByPeriod: { pmPeak: 1 },
    } as ShapeProperties;

    expect(routeCardDisplayHeadway(outbound, 'pmPeak')).toBe(9);
    expect(routeCardDisplayHeadway(inbound, 'pmPeak')).toBe(9);
    // Agency list collapses directions — must still be 9, never the 1-min min-stop.
    expect(routeListDisplayHeadway([outbound, inbound], 'pmPeak')).toBe(9);
    // #314: no worstDirectionHeadwayByPeriod on this fixture, so the filter falls back to
    // inbound's own period headway (9), not its 1-min minStopHeadway.
    expect(routeFilterHeadway(inbound, 'pmPeak')).toBe(9);
  });

  it('Near You does not show overnight hourly spikes when period summary is null (#206)', () => {
    const p = {
      ...base,
      routeShortName: '506',
      routeLongName: 'Carlton',
      headway: 10,
      headwayByPeriod: {
        amPeak: 10,
        midday: 10,
        pmPeak: 10,
        evening: 10,
        late: 10,
        overnight: null,
      },
      headwayByHour: { 26: 2 },
    } as ShapeProperties;

    expect(routeCardDisplayHeadway(p, 'overnight')).toBeNull();
    expect(routeListDisplayHeadway([p], 'overnight')).toBeNull();
    expect(routeCardDisplayHeadway(p, 'midday')).toBe(10);
  });

  it('does not let a shared-stop cadence create service in an explicit no-service period', () => {
    const p = {
      ...base,
      headwayByPeriod: { overnight: null },
      headsignMinStopHeadwayByPeriod: { overnight: 10 },
    } as ShapeProperties;

    expect(routeFilterHeadway(p, 'overnight')).toBeNull();
  });

  it('does not replace an explicit no-service period with a shared-stop cadence', () => {
    const p = {
      ...base,
      headway: 22,
      headwayByPeriod: { overnight: null },
      headsignMinStopHeadwayByPeriod: { overnight: 10 },
    } as ShapeProperties;

    expect(routeCardDisplayHeadway(p, 'overnight')).toBeNull();
  });

  it('shows the active cadence while full-period coverage still records multi-hour voids (#507)', () => {
    const p = {
      headway: 10,
      headwayByPeriod: { overnight: 10 },
      headwayByPeriodSustained: { overnight: false },
      periodCoverageHeadway: { overnight: 171 },
      tier: '10',
      nightService60: true,
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'overnight')).toBe(10);
    expect(routeFilterHeadway(p, 'overnight')).toBe(171);
    // #1322: a row that does not run through the night by the Night Service test has no Overnight value at all.
    expect(routeFilterHeadway({ ...p, nightService60: false }, 'overnight')).toBeNull();
  });

  it('preserves active-service cadence on cards while filtering by full-period coverage (#507)', () => {
    const p = {
      headway: 36,
      headwayByPeriod: { overnight: 24 },
      headwayByPeriodSustained: { overnight: true },
      periodCoverageHeadway: { overnight: 190 },
      tier: '30',
      nightService60: true,
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'overnight')).toBe(24);
    expect(routeFilterHeadway(p, 'overnight')).toBe(190);
  });

  it('preserves cadence for sustained infrequent routes with coverage > 60m', () => {
    const p = {
      headway: 60,
      headwayByPeriod: { midday: 60 },
      headwayByPeriodSustained: { midday: true },
      periodCoverageHeadway: { midday: 61 },
      tier: '60',
    } as ShapeProperties;
    expect(routeCardDisplayHeadway(p, 'midday')).toBe(60);
    expect(routeFilterHeadway(p, 'midday')).toBe(61);
  });

  it('does not replace null worst-direction coverage with a shared-stop cadence', () => {
    const p = {
      ...base,
      headwayByPeriod: { overnight: 30 },
      headwayByPeriodSustained: { overnight: true },
      periodCoverageHeadway: { overnight: 167 },
      worstDirectionPeriodCoverageHeadway: { overnight: null },
      headsignMinStopHeadwayByPeriod: { overnight: 29 },
    } as ShapeProperties;
    expect(routeFilterHeadway(p, 'overnight')).toBeNull();
  });

  it('detects partial period service for routes starting late or ending early (#507)', () => {
    const withCoverage = {
      periodCoverageHeadway: { overnight: 171 },
    } as unknown as ShapeProperties;
    expect(hasDirectionPeriodService(withCoverage, 'overnight')).toBe(true);

    const withHourly = {
      headwayByHour: { 5: 10 },
    } as unknown as ShapeProperties;
    expect(hasDirectionPeriodService(withHourly, 'overnight')).toBe(true);

    const withZeroService = {
      periodCoverageHeadway: { overnight: null },
      headwayByPeriod: { midday: 10 },
      headsignMinStopHeadwayByPeriod: { overnight: 10 },
      headwayByHour: { 12: 10 },
    } as unknown as ShapeProperties;
    expect(hasDirectionPeriodService(withZeroService, 'overnight')).toBe(false);
    expect(hasDirectionPeriodService(withZeroService, 'midday')).toBe(true);
    expect(hasDirectionPeriodService(withZeroService, 'all')).toBe(true);
  });
});

describe('compareSideListText (CIV-844)', () => {
  const plain = (t: string | null) => t?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') ?? null;
  it('reads each side in Ryan\'s format, "A every 3 · B every 4"', () => {
    expect(plain(compareSideListText('A', { headway: 3, limited: false }))).toBe('A every 3 min');
    expect(plain(compareSideListText('B', { headway: 4, limited: false, sharedHeadway: 2 }))).toBe('B every 4 min');
  });
  it('keeps the words that name a late start or early end, as the list row does (Atlas-Internal#2148)', () => {
    expect(plain(compareSideListText('A', { headway: 15, limited: false, edgeText: 'every 30 min, then every 15 from 7:22 AM' }))).toBe('A every 30 min, then every 15 from 7:22 AM');
    expect(plain(compareSideListText('B', { headway: 30, limited: false, edgeText: 'every 30 min until 12:58 AM' }))).toBe('B every 30 min until 12:58 AM');
    expect(plain(compareSideListText('A', { headway: 15, limited: false, edgeText: 'At 9:02 AM and 9:35 AM, then every 15 min from 10:05 AM' }))).toBe('A at 9:02 AM and 9:35 AM, then every 15 min from 10:05 AM');
  });
  it('uses the existing words for a side without a number, and nothing for a side without the route', () => {
    expect(plain(compareSideListText('A', { headway: null, limited: false, noRegular: true }))).toBe('A Irregular');
    expect(plain(compareSideListText('B', { headway: 999, limited: true }))).toBe('B limited');
    expect(plain(compareSideListText('B', { headway: null, limited: false }))).toBeNull();
  });
  it('never breaks a number from its unit or a time from its AM, so neither sits alone on the last line of a narrow row', () => {
    for (const edgeText of [undefined, 'every 30 min, then every 15 from 7:22 AM', 'every 23 min until 10:08 PM, then every 30–60 min', 'every 30 min, with one 60 min gap', 'every 15 min, with two 30 min gaps']) {
      const text = compareSideListText('A', { headway: 30, limited: false, edgeText })!;
      expect(text).not.toMatch(/\d (min|AM|PM)\b/);
      expect(text).not.toMatch(/ gaps?\b/);
      expect(text).toMatch(/\d\u00a0min\b/);
    }
  });
});

