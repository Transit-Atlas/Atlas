// CIV-4985 (Atlas-Internal #1540): a route's break ends where its trips start again, the way its first and last are read.
// West Coast Express on a weekday: westbound in the morning, eastbound from Waterfront at 3:50 PM, first seen at the
// reference stops at 4:19 PM. route_frequency read the line-wide break as 8:40 AM–4:19 PM.
import { describe, expect, it } from 'vitest';
import { routeRuns } from '../routeRuns';

const span = (first: number, last: number) => ({ first, last });
const westbound = { directionId: 1, departuresByHour: { '6': 2, '7': 2, '8': 1 }, departureSpan: span(380, 520), tripStartFirst: 330, tripStartLast: 460 };
const eastbound = { directionId: 0, departuresByHour: { '16': 2, '17': 2, '18': 1 }, departureSpan: span(979, 1100), tripStartFirst: 950, tripStartLast: 1080 };

describe('routeRuns ends a break at the first boarding after it (CIV-4985)', () => {
  it('reads the West Coast Express break to 3:50 PM, when eastbound leaves Waterfront', () => {
    const runs = routeRuns([westbound, eastbound], undefined)!;
    expect(runs.gaps).toEqual([[520, 950]]);
  });

  it('leaves a break alone when no trip starts inside it', () => {
    const late = { ...eastbound, tripStartFirst: 979 };
    expect(routeRuns([westbound, late], undefined)!.gaps).toEqual([[520, 979]]);
  });
});
