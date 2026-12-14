// CIV-5390 (Atlas-Internal#1613): YRT 85 "Leslie Street via Rutherford GO Station" is measured at Napa Valley Av / Sunset
// Ridge (3396), a stop only its morning trips pass. Its afternoon and evening trips leave Rutherford GO Platform 4 (3335),
// so no edge was read for those periods and the stop card read a bare "every 16 min" for 3 trips, 7:02-7:34 PM.
import { describe, expect, it } from 'vitest';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { stopOwnEdgeText } from '../../shared/stopRoutes';

// The row's own departures (GTFS minutes) at each stop, weekday 2026-12-16, from YRT's feed.
const measuring = [345, 361, 377, 393, 409, 425, 441, 457, 473, 489, 505];
const platform4 = [379, 395, 411, 427, 443, 464, 480, 496, 512, 528, 544, 989, 1002, 1018, 1034, 1052, 1068, 1084, 1100, 1110, 1126, 1142, 1158, 1174];
const deps = new Map<string, number[]>([['3396', measuring], ['3335', platform4]]);

describe('a row read at the stop where its measuring stop has no trips in the period (CIV-5390)', () => {
  const edges = stopPeriodEdges(deps, '3396', ownEdgesAtStop(measuring), ['3396', '3335']);

  it('reads the evening and PM peak edges at Platform 4 by the measuring stop rule', () => {
    expect(edges?.['3335']?.evening).toEqual([1142, 1174, 3]);
    expect(edges?.['3335']?.ownEdge?.evening).toMatchObject({ until: 1174 });
    expect(edges?.['3335']?.ownEdge?.pmPeak).toMatchObject({ from: 989 });
  });

  it('words them on the stop card and in stop_frequency', () => {
    const p = { stopPeriodEdges: edges ?? undefined };
    expect(stopOwnEdgeText(p, '3335', 'evening')).toBe('every 16 min until 7:34 PM');
    expect(stopOwnEdgeText(p, '3335', 'pmPeak')).toBe('every 16 min from 4:29 PM');
  });

  it('adds no edge where the measuring stop has trips in the period', () => {
    expect(edges?.['3335']?.ownEdge?.amPeak).toBeUndefined();
  });
});
