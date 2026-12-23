import { describe, expect, it } from 'vitest';
import { diffSummaries, summarizeFeatures, type Row, type Summary } from './diff-period-figures';

const row = (route: string, day: string, over: Partial<Row> = {}): Row => ({
  route, day, direction: '0 to Downtown', routeFigure: {}, directionFigure: {}, steady: {}, longestGap: {}, edge: {}, stretchEdges: {}, ...over,
});
const side = (slug: string, rows: Row[]): Summary => ({ [slug]: Object.fromEntries(rows.map((r, i) => [`${r.route} | ${r.day} | ${i}`, r])) });

describe('diff-period-figures', () => {
  it('summarizes every route row, with a route figure or without one, and skips stops', () => {
    const rows = summarizeFeatures([
      { properties: { routeId: 'r1', routeShortName: '5', day: 'Weekday', directionId: 1, headsign: 'West', routeFilterHeadwayByPeriod: { amPeak: 20 }, directionFilterHeadwayByPeriod: { amPeak: 20 }, headwayByPeriodSustained: { amPeak: false }, maxGapByPeriod: { amPeak: 20 } } },
      { properties: { routeId: 'r2', routeShortName: '9', day: 'Sunday', directionId: 0, headsign: 'East' } },
      { properties: { stopId: 's1', routeId: 'r1' } },
    ]);
    expect(Object.keys(rows)).toEqual(['r1 | Weekday | 1 | West', 'r2 | Sunday | 0 | East']);
    expect(rows['r1 | Weekday | 1 | West']).toMatchObject({ route: '5', routeFigure: { amPeak: 20 }, steady: { amPeak: false }, longestGap: { amPeak: 20 } });
    expect(rows['r2 | Sunday | 0 | East'].routeFigure).toEqual({});
  });

  it('lists a figure that goes from none to a value or the reverse, on every day type and period', () => {
    const before = side('a', [row('7', 'Saturday', { routeFigure: { evening: null }, directionFigure: { evening: 30 } }), row('8', 'Sunday', { routeFigure: { midday: 40 } })]);
    const after = side('a', [row('7', 'Saturday', { routeFigure: { evening: 30 }, directionFigure: { evening: 30 } }), row('8', 'Sunday', { routeFigure: {} })]);
    const { changes, report } = diffSummaries(before, after);
    expect(changes).toEqual([
      { slug: 'a', route: '7', day: 'Saturday', direction: 'route', period: 'evening', what: 'route figure', before: null, after: 30 },
      { slug: 'a', route: '8', day: 'Sunday', direction: 'route', period: 'midday', what: 'route figure', before: 40, after: null },
    ]);
    expect(report).toContain('From none to a value: 1 routes. From a value to none: 1 routes.');
  });

  it('reports the steady flag and the longest gap, and compares figures only against an older summary', () => {
    const before = side('a', [row('5', 'Weekday', { routeFigure: { amPeak: 20 }, directionFigure: { amPeak: 20 }, steady: { amPeak: false }, longestGap: { amPeak: 20 } })]);
    const after = side('a', [row('5', 'Weekday', { routeFigure: { amPeak: 4 }, directionFigure: { amPeak: 4 }, steady: { amPeak: true }, longestGap: { amPeak: 20 } })]);
    const { changes, report } = diffSummaries(before, after);
    expect(changes.map(c => [c.what, c.before, c.after])).toEqual([['direction figure', 20, 4], ['route figure', 20, 4], ['steady', false, true]]);
    expect(report).toContain('| a | 5 | Weekday | 0 to Downtown | amPeak | steady | not steady | steady |');
    expect(report).toContain('Crossed 15 minutes: 1 routes (1 cells to 15 or under, 0 cells to over 15).');
    const old = side('a', [{ route: '5', day: 'Weekday', direction: '0 to Downtown', routeFigure: { amPeak: 20 }, directionFigure: { amPeak: 20 } }]);
    const older = diffSummaries(old, after);
    expect(older.changes.map(c => c.what)).toEqual(['direction figure', 'route figure']);
    expect(older.report).toContain('only the figures are compared');
  });

  it("CIV-6782: names a direction's figure by the row it was read from, not a few-trip row that repeats it (Kingston 2)", () => {
    const at = (headsign: string, own: number | null, figure: number | null) => ({ properties: { routeId: '2', routeShortName: '2', day: 'Weekday', directionId: 1, headsign, headwayByPeriod: { midday: own }, directionFilterHeadwayByPeriod: { midday: figure } } });
    const lines = (b: ReturnType<typeof at>[], a: ReturnType<typeof at>[]) => diffSummaries({ kingston: summarizeFeatures(b) }, { kingston: summarizeFeatures(a) }).changes
      .filter(c => c.what === 'direction figure').map(c => [c.direction, c.before, c.after]);
    const few = (figure: number | null) => [at('Bus Terminal', null, figure), at('St. Lawrence College', null, figure)];
    // The row the figure came from is new: one line, with its name.
    expect(lines(few(null), [...few(30), at('Train Station', 30, 30)])).toEqual([['1 to Train Station', null, 30]]);
    // The same row gone again.
    expect(lines([...few(30), at('Train Station', 30, 30)], few(null))).toEqual([['1 to Train Station', 30, null]]);
    // No row has a figure of its own: each keeps its name.
    expect(lines(few(null), few(30)).map(l => l[0])).toEqual(['1 to Bus Terminal', '1 to St. Lawrence College']);
    // Two rows with their own figures keep their own lines.
    expect(lines([at('East', 20, 20), at('West', 40, 20)], [at('East', 30, 30), at('West', 60, 30)]).map(l => l[0])).toEqual(['1 to East', '1 to West']);
  });

  it('counts a route whose name has spaces once, and routes with the same first word apart', () => {
    const rows = (v: number) => [
      row('Line 1', 'Weekday', { routeFigure: { amPeak: v } }), row('Line 1', 'Saturday', { routeFigure: { amPeak: v } }),
      row('Line 2', 'Weekday', { routeFigure: { amPeak: v } }),
    ];
    const { report } = diffSummaries(side('a', rows(20)), side('a', rows(12)));
    expect(report).toContain('Compared 1 agencies: 2 routes with a change, 3 changed cells');
    expect(report).toContain('- a: 2');
    expect(report).toContain('Shorter: 2 routes (3 cells). Longer: 0 routes (0 cells).');
  });

  it('sorts by agency, then by the size of the change, with a summary first', () => {
    const before: Summary = { ...side('b', [row('1', 'Weekday', { routeFigure: { amPeak: 30 } })]), ...side('a', [row('1', 'Weekday', { routeFigure: { amPeak: 14, midday: 40, pmPeak: 9 } })]) };
    const after: Summary = { ...side('b', [row('1', 'Weekday', { routeFigure: { amPeak: 10 } })]), ...side('a', [row('1', 'Weekday', { routeFigure: { amPeak: 12, midday: 15, pmPeak: null } })]) };
    const { changes, report } = diffSummaries(before, after);
    expect(changes.map(c => [c.slug, c.period])).toEqual([['a', 'pmPeak'], ['a', 'midday'], ['a', 'amPeak'], ['b', 'amPeak']]);
    expect(report.indexOf('Routes changed per agency')).toBeLessThan(report.indexOf('| Agency |'));
    // 40 to 15 crosses 30, 20 and 15; 30 to 10 crosses 20 and 15; 14 to 12 crosses none.
    expect(report).toContain('Crossed 15 minutes: 2 routes');
    expect(report).toContain('Crossed any tier boundary (10, 15, 20, 30, 60): 2 routes (2 cells).');
  });

  it('prints a headline with its part-period words, not the bare number (CIV-3921)', () => {
    const plain = { routeId: 'r1', routeShortName: '5', day: 'Weekday', directionId: 1, headsign: 'West', tier: '10', headway: 30, headwayByPeriod: { evening: 30 }, stretchRole: 'main' };
    const until = { ...plain, headway: 45, headwayByPeriod: { evening: 45 }, stretchPeriodEdge: { evening: { until: 1241, every: 45 } } };
    const before = summarizeFeatures([{ properties: plain }]);
    const after = summarizeFeatures([{ properties: until }]);
    expect(Object.values(before)[0].words).toBeUndefined();
    expect(Object.values(after)[0].words).toEqual({ evening: 'every 45 min until 8:41 PM' });
    const { changes, report } = diffSummaries({ a: before }, { a: after });
    expect(changes).toContainEqual(expect.objectContaining({ what: 'headline', period: 'evening', before: 30, after: 45, afterWords: 'every 45 min until 8:41 PM' }));
    expect(report).toContain('45 (every 45 min until 8:41 PM)');
  });

  it('lists a card edge that appears, with its time and spacing (CIV-1411)', () => {
    const rows = summarizeFeatures([{ properties: { routeId: 'r1', routeShortName: '5', day: 'Weekday', directionId: 1, headsign: 'West', stretchPeriodEdge: { amPeak: { from: 448.2, every: 4, stretch: 'main' } }, stretchMeta: { main: { edge: { amPeak: { from: 448.2, every: 4 } } }, tails: [] } } }]);
    expect(rows['r1 | Weekday | 1 | West']).toMatchObject({ edge: { amPeak: 'every 4 from 7:28 (main)' }, stretchEdges: { amPeak: 'main: every 4 from 7:28' } });
    const { changes } = diffSummaries(side('a', [row('5', 'Weekday')]), side('a', [row('5', 'Weekday', { edge: { amPeak: 'every 4 from 7:28 (main)' } })]));
    expect(changes.map(c => [c.what, c.before, c.after])).toEqual([['card edge', null, 'every 4 from 7:28 (main)']]);
  });
});
