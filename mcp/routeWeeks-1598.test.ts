import { describe, expect, it } from 'vitest';
import { routeWeeks } from './liveTools';

// #1598: TTC's route answers read the agency manifest's weeks (2026-12-04 to 12-11 and 11-27 to 12-04: 8 days each,
// sharing 12-04) while the route's own figures counted 12-05 to 12-10 and 11-28 to 12-04. A route gives its own weeks.
describe("a Live route answer's weeks are the route's own (#1598)", () => {
  const manifest = { thisWeek: { from: '2026-12-04', to: '2026-12-11' }, lastWeek: { from: '2026-11-27', to: '2026-12-04' } };
  it('reads the whole-day band\'s counted days', () => {
    const bands = { all: { thisWeek: { dates: ['2026-12-05', '2026-12-07', '2026-12-10'] }, lastWeek: { dates: ['2026-11-28', '2026-12-04'] } } };
    expect(routeWeeks(bands, manifest)).toEqual({ thisWeek: { from: '2026-12-05', to: '2026-12-10' }, lastWeek: { from: '2026-11-28', to: '2026-12-04' } });
  });
  it('keeps the manifest weeks when the route gives no days', () => {
    expect(routeWeeks({}, manifest)).toEqual(manifest);
  });
});
