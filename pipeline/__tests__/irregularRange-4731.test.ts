import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computePeriodGapSpread } from '../headway/periods';
import { routeCardRowValue } from '../../shared/routeCardRowValue';
import { readCardAtMapStop } from '../../shared/routeCardMapStop';
import { cardModelFor } from '../../scripts/mcp/atlasData/cardLines';
import type { ShapeProperties } from '../../shared/cardTypes';
import type { PeriodGapSpread } from '../../shared/routeProperties';

// CIV-4731 (Ryan, 2026-12-09, "1"): "A card row that would read "Irregular" shows "every A–B min" (shortest to longest wait in
// that part of the day) when its typical wait is 15 min or less, no wait is over an hour, and at least 4 buses run."

// TransLink 321 toward Surrey Central, Saturday 6–9 AM, at Oxford St @ Russell Ave (TransLink's own timetable, CIV-4731).
const clock = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const tl321 = ['6:08', '6:17', '6:25', '6:41', '6:49', '6:57', '7:05', '7:13', '7:33', '7:53', '8:03', '8:14', '8:36', '8:48'].map(clock);

// A row the card reads "Irregular" for (exo MA's unsteady midday stretch, #962), carrying a gap spread for the period.
const irregularRow = (spread?: PeriodGapSpread, extra: Record<string, unknown> = {}) => ({
  routeId: 'R', routeShortName: 'R', routeLongName: '', directionId: 0, headsign: 'A', tier: 'limited',
  headwayByPeriod: { amPeak: null }, stretchRole: 'main', stretchIndex: 0,
  directionFilterHeadwayByPeriod: { amPeak: 301 }, stretchPeriodHeadway: { amPeak: 301 }, stretchPeriodSustained: { amPeak: false },
  ...(spread ? { periodGapSpread: { amPeak: spread } } : {}), ...extra,
}) as unknown as ShapeProperties;
const ctx = { period: 'amPeak' as const, hoveredHour: null, stretchMode: true, noRegularService: false, maxHeadway: Infinity };

describe('a frequent row reads its waits, not Irregular (CIV-4731)', () => {
  const spread = computePeriodGapSpread(tl321).amPeak!;

  it('the gap spread is the shortest, typical and longest wait between the period\'s buses, and how many run', () => {
    expect(spread).toEqual({ low: 8, typical: 10, high: 22, buses: 14 });
  });

  it('TransLink 321, Saturday morning: "every 8–22 min" in place of Irregular, with its dot unchanged', () => {
    const before = routeCardRowValue(irregularRow(), ctx);
    expect(before.rowNoRegular).toBe(true);
    const row = routeCardRowValue(irregularRow(spread), ctx);
    expect(row.rowNoRegular).toBe(false);
    expect(row.isLimited).toBe(false);
    expect(row.headwayLabel).toBe('every 8–22 min');
    expect(row.shownHeadway).toBe(22);
    expect(row.colorHeadway).toBe(before.colorHeadway);
    expect(row.dimmed).toBe(before.dimmed);
  });

  it('keeps Irregular past any one limit: typical wait over 15, a wait over an hour, or under 4 buses', () => {
    for (const s of [{ ...spread, typical: 16 }, { ...spread, high: 61 }, { ...spread, buses: 3 }]) {
      expect(routeCardRowValue(irregularRow(s), ctx).rowNoRegular).toBe(true);
    }
    expect(routeCardRowValue(irregularRow({ ...spread, typical: 15, high: 60, buses: 4 }), ctx).headwayLabel).toBe('every 8–60 min');
  });

  it('a row whose words say when it starts or stops keeps them (dry run: Akron 55 weekday morning "every 15 min from 7:39 AM")', () => {
    const rows = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/akron-55-weekday-4731.json'), 'utf8')) as ShapeProperties[];
    const lines = (rs: ShapeProperties[]) => JSON.stringify(cardModelFor({ rows: rs } as never, 'amPeak')).match(/- to [^"]*/g)?.join('\n');
    expect(lines(rows)).toContain('every 15 min from 7:39 AM');
    expect(lines(rows)).toBe(lines(rows.map(r => ({ ...r, periodGapSpread: undefined }))));
  });

  it('a row with no buses of its own in the period, an hour hovered or All day keeps its words', () => {
    expect(routeCardRowValue(irregularRow(spread, { noOwnServiceByPeriod: ['amPeak'] }), ctx).rowNoRegular).toBe(true);
    expect(routeCardRowValue(irregularRow(spread), { ...ctx, hoveredHour: 7 }).headwayLabel).not.toBe('every 8–22 min');
  });

  it('where the card reads the period at the map stop, the spread is the map stop\'s', () => {
    const stretchSpread = { low: 5, typical: 9, high: 14, buses: 20 };
    const row = { ...irregularRow(spread), stretchMeta: { main: { refStop: 's', rows: { cadence: { amPeak: 9 }, longestGap: { amPeak: 14 }, consistent: [], hourly: {}, gapSpread: { amPeak: stretchSpread } } } } } as unknown as ShapeProperties;
    expect(readCardAtMapStop(row).periodGapSpread?.amPeak).toEqual(stretchSpread);
  });

  it('reads every limit from its shared source, never a typed number', () => {
    const src = readFileSync(resolve(__dirname, '../../shared/irregularRange.ts'), 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '');
    expect(src).toMatch(/FREQUENT_MINUTES/);
    expect(src).toMatch(/PERIOD_COVERAGE_MAX_HEADWAY/);
    expect(src).toMatch(/MIN_CARD_ROW_DEPARTURES/);
    expect(src.split('\n').filter(l => !l.trim().startsWith('//') && /\b(15|60|4)\b/.test(l))).toEqual([]);
  });
});
