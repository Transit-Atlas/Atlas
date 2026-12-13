import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { directionHourSeries, routeHourModel } from '../../../shared/hourChartModel';
import { readCardAtMapStop } from '../../../shared/routeCardMapStop';

/**
 * CIV-3802: naming a direction's end sections (stretchNamedRow) splits its card rows; the hour chart is left as it was. Before the
 * split the direction showed one row, the pattern that runs farthest; #2175 (CIV-3777): the chart reads that row, not no bars.
 */
describe('hour chart with named end-section rows (CIV-3802, #2175)', () => {
  const hours = [7, 8, 12, 16];
  const row = (headsign: string, headway: number, role: { stretchRole: 'main' | 'tail'; stretchIndex: number } | null) => ({
    routeId: '221', routeShortName: '221', directionId: 0, headsign, tier: '30', headway,
    headwayByPeriod: { amPeak: headway, midday: headway, pmPeak: headway },
    departuresByHour: { 7: 2, 8: 2, 12: 1, 16: 2 }, headwayByHour: { 7: headway, 8: headway, 12: 60, 16: headway },
    ...(role ? { ...role, stretchNamedRow: true } : { stretchRole: 'main', stretchIndex: 0 }),
  }) as unknown as ShapeProperties;
  // Pace 221 northbound: every bus runs to Cumberland Metra (the main stretch); Wolf Rd & Piper Ln runs farther (a section).
  const named = [row('Cumberland Metra', 20, { stretchRole: 'main', stretchIndex: 0 }), row('Wolf Rd & Piper Ln', 38, { stretchRole: 'tail', stretchIndex: 1 })];
  const before = [row('Wolf Rd & Piper Ln', 38, null)];

  it('a named direction keeps the bars of the row it showed before the split', () => {
    const after = directionHourSeries({ dirId: 0, realTier: named, span: [] }, 'amPeak', hours);
    expect(after).toEqual(directionHourSeries({ dirId: 0, realTier: before, span: [] }, 'amPeak', hours));
    expect(Object.values(after).some(v => v != null)).toBe(true);
  });

  // CIV-5247 (#1683): RIPTA 20 southbound: two named end sections (Job Lot, TF Green), the card's Shared stretch line every
  // 15 / 20 / 15, while the chart drew the farthest section's own every 30.
  it('a named direction whose card shows a Shared stretch line reads that line, hour by hour', () => {
    const tails = [row('TF Green', 30, { stretchRole: 'tail', stretchIndex: 0 }), row('Job Lot', 30, { stretchRole: 'tail', stretchIndex: 1 })];
    const shared = { amPeak: 15, midday: 20, pmPeak: 15 } as const;
    const sharedIn = (_dir: number, p: string) => (p in shared ? { headway: shared[p as keyof typeof shared] } : null);
    const bars = directionHourSeries({ dirId: 0, realTier: tails, span: [] }, 'amPeak', hours, sharedIn);
    const plain = directionHourSeries({ dirId: 0, realTier: tails, span: [] }, 'amPeak', hours);
    for (const h of hours) expect(bars[h]).toBe(plain[h] == null ? null : h < 9 ? 15 : h < 15 ? 20 : 15);
    expect(Object.values(bars).some(v => v === 15)).toBe(true);
  });

  it('a named direction with no Shared stretch line keeps its own bars', () => {
    expect(directionHourSeries({ dirId: 0, realTier: named, span: [] }, 'amPeak', hours, () => null))
      .toEqual(directionHourSeries({ dirId: 0, realTier: named, span: [] }, 'amPeak', hours));
  });

  it('the farthest section stands for the direction whatever order the rows come in', () => {
    const reversed = directionHourSeries({ dirId: 0, realTier: [...named].reverse(), span: [] }, 'pmPeak', hours);
    expect(reversed).toEqual(directionHourSeries({ dirId: 0, realTier: before, span: [] }, 'pmPeak', hours));
  });
});

/** The whole chart (every hour, both directions) is the same with the rows named as before they were, in every period. */
describe('whole hour chart with named end-section rows (CIV-3802, #2175)', () => {
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const mk = (directionId: number, headsign: string, headway: number, role: { stretchRole: 'main' | 'tail'; stretchIndex: number; named?: true }) => ({
    routeId: 'LW', routeShortName: 'LW', directionId, headsign, tier: '30', headway,
    headwayByPeriod: { amPeak: headway, midday: headway, pmPeak: headway * 2, evening: headway, late: 97 },
    departuresByHour: Object.fromEntries(hours.map(h => [h, h < 5 ? 0 : 2])),
    headwayByHour: Object.fromEntries(hours.map(h => [h, h < 5 ? null : headway + (h % 3) * 15])),
    stretchRole: role.stretchRole, stretchIndex: role.stretchIndex, ...(role.named ? { stretchNamedRow: true } : {}),
  }) as unknown as ShapeProperties;
  const eastbound = mk(1, 'Union Station GO', 13, { stretchRole: 'main', stretchIndex: 0 });
  const named = [
    mk(0, 'Aldershot GO', 30, { stretchRole: 'main', stretchIndex: 0, named: true }),
    mk(0, 'West Harbour GO', 60, { stretchRole: 'tail', stretchIndex: 0, named: true }),
    mk(0, 'Confederation GO', 90, { stretchRole: 'tail', stretchIndex: 1, named: true }),
  ];
  // Before the split the westbound card showed one row, the trains that run farthest (GO LW, weekday: "to Confederation GO").
  const combined = mk(0, 'Confederation GO', 90, { stretchRole: 'main', stretchIndex: 0 });
  const periods = ['amPeak', 'midday', 'pmPeak', 'evening', 'late'] as const;

  for (const period of periods) it(`${period}: the chart reads the same as before the rows were named`, () => {
    const readingOf = (g: { realTier: ShapeProperties[]; span: ShapeProperties[]; dirId?: number }) => ({ byHour: directionHourSeries(g, period, hours) });
    const before = routeHourModel({
      groups: [{ dirId: 1, realTier: [eastbound], span: [] }, { dirId: 0, realTier: [combined], span: [] }],
      directions: [eastbound, combined], primaryMultiBranch: undefined, period, hours, readingOf,
    });
    const after = routeHourModel({
      groups: [{ dirId: 1, realTier: [eastbound], span: [] }, { dirId: 0, realTier: named, span: [] }],
      directions: [eastbound, ...named], primaryMultiBranch: { realTier: named, span: [] }, period, hours, readingOf,
    });
    expect(after.defaultMerged).toEqual(before.defaultMerged);
    expect(after.directionsWithHours.map(e => e.byHour)).toEqual(before.directionsWithHours.map(e => e.byHour));
    expect(after.hasTrunkSparkline).toBe(false);
  });
});

/**
 * #2175 (CIV-3777): the card reads each row at its stretch's stop before the chart sees it, so a named section row carries only its
 * own trips (Pace 221's Wolf Rd row: 13). Before the split the direction's one row was read at the main stretch's stop (24 trips);
 * the chart reads the unsplit row there again, so the northbound-only hours keep their bars.
 */
describe('named rows read at the main stretch stop (#2175)', () => {
  const hours = [6, 7, 8, 15, 16, 17, 18];
  const stretch = (trips: number, cadence: number, byHour: Record<number, number>) => ({
    trips, departuresByHour: byHour,
    rows: { cadence: { amPeak: cadence, pmPeak: cadence }, hourly: Object.fromEntries(Object.entries(byHour).map(([h, n]) => [h, n > 0 ? Math.round(60 / n) : null])) },
  });
  // Main stretch (Rosemont to Touhy Ave): every northbound bus. Wolf Rd section: only its own buses, none at 8 or 18.
  const stretchMeta = {
    main: stretch(24, 20, { 6: 3, 7: 4, 8: 2, 15: 2, 16: 3, 17: 3, 18: 2 }),
    tails: [stretch(10, 30, { 6: 2, 7: 2, 8: 1, 15: 1, 16: 1, 17: 2, 18: 1 }), stretch(13, 40, { 6: 1, 7: 2, 8: 0, 15: 1, 16: 2, 17: 1, 18: 0 })],
  };
  const row = (headsign: string, role: 'main' | 'tail', stretchIndex: number, named: boolean) => readCardAtMapStop({
    routeId: '221', routeShortName: '221', directionId: 0, headsign, tier: '30', headway: 20,
    headwayByPeriod: { amPeak: 20, pmPeak: 20 }, departuresByHour: {}, headwayByHour: {},
    stretchRole: role, stretchIndex, stretchMeta, ...(named ? { stretchNamedRow: true } : {}),
  } as unknown as ShapeProperties);
  const named = [row('Cumberland Metra', 'tail', 0, true), row('Wolf Rd & Piper Ln', 'tail', 1, true)];
  const before = [row('Wolf Rd & Piper Ln', 'main', 0, false)];

  for (const period of ['amPeak', 'pmPeak'] as const) it(`${period}: every hour the main stretch runs keeps its bar`, () => {
    const after = directionHourSeries({ dirId: 0, realTier: named, span: [] }, period, hours);
    expect(after).toEqual(directionHourSeries({ dirId: 0, realTier: before, span: [] }, period, hours));
    expect(after[8]).not.toBeNull();
    expect(after[18]).not.toBeNull();
  });
});
