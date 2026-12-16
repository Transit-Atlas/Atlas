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

// Roam 8X eastbound on a weekday: its 10:40 PM last trip passes the reference stop at 10:47 PM. The break before it read
// "10:40 PM-10:47 PM", after the last trip had left, and the route's own 8:51-9:40 PM break was in no answer.
describe("routeRuns ends a break at the day's last trip where that trip is the next one seen (#1890)", () => {
  const gaps: Array<[number, number]> = [[1251, 1367]];
  const roam = { directionId: 1, departuresByHour: { '19': 1, '20': 1, '22': 1 }, departureSpan: { first: 1182, last: 1367, gaps }, tripStartFirst: 1130, tripStartLast: 1360 };

  it('never starts a break at the last trip of the day', () => {
    const runs = routeRuns([roam], undefined)!;
    expect(runs.gaps).toEqual([[1251, 1360]]);
    expect(runs.last).toBe(1360);
  });

  it('still starts a break at the last boarding of a row that is not seen again', () => {
    const done = { directionId: 0, departuresByHour: { '19': 1, '20': 1 }, departureSpan: span(1182, 1251), tripStartFirst: 1130, tripStartLast: 1270 };
    const next = { directionId: 1, departuresByHour: { '22': 1, '23': 1 }, departureSpan: span(1367, 1400), tripStartFirst: 1367, tripStartLast: 1400 };
    expect(routeRuns([done, next], undefined)!.gaps).toEqual([[1270, 1367]]);
  });
});
