import { describe, expect, it } from 'vitest';
import { rowRuleWords, rowTrips } from '../../../shared/rowTrips';
import { routeCardRowValue } from '../../../shared/routeCardRowValue';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

const row = (over: Partial<ShapeProperties>): ShapeProperties => ({
  routeId: '77', routeShortName: '77', routeLongName: 'Belmont', directionId: 0, headsign: 'A', tier: '10', headway: 10,
  ...over,
} as ShapeProperties);

describe('rowTrips (CIV-1069): a row reads its value, gap and part-period words from the same trips', () => {
  it('a headsign with no service of its own in the period reads nothing (CTA 77 Belmont & Octavia, AM peak)', () => {
    const octavia = row({ headsign: 'Belmont & Octavia', headwayByPeriod: { amPeak: 10, midday: 10 }, maxGapByPeriod: { amPeak: 180, midday: 360 }, noOwnServiceByPeriod: ['amPeak', 'midday'] });
    expect(rowTrips(octavia, 'amPeak')).toEqual({ value: null, longestGap: null, partPeriod: undefined, noOwnService: true });
    const card = routeCardRowValue(octavia, { period: 'amPeak', hoveredHour: null, stretchMode: false, noRegularService: false, maxHeadway: Infinity });
    expect(card.rowNoRegular).toBe(true);
    expect(card.headway).toBeUndefined();
  });

  it('a stretch row pairs its value with the stretch\'s gap, from the same pooled departures (Sun Metro 205)', () => {
    const main = row({
      stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { midday: 18 }, maxGapByPeriod: { midday: 315 },
      stretchMeta: { main: { stops: 13, refStop: 's', trips: 58, period: { midday: 18 }, maxGap: { midday: 20 } }, tails: [] },
    });
    expect(rowTrips(main, 'midday')).toMatchObject({ value: 18, longestGap: 20 });
  });

  it('a row faster than its stretch keeps its own gap (NYCT R late: 13 beside the stretch\'s 165, CIV-1074 2c)', () => {
    const r = row({
      stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { late: 13 }, maxGapByPeriod: { late: 15 },
      stretchMeta: { main: { stops: 40, refStop: 's', trips: 90, period: { late: 20 }, maxGap: { late: 165 } }, tails: [] },
    });
    expect(rowTrips(r, 'late')).toMatchObject({ value: 13, longestGap: 15 });
  });

  it('a period that is not steady, off a stretch, reads its full-window wait, not the median (CIV-1074 2a)', () => {
    const r = row({ headwayByPeriod: { midday: 13 }, headwayByPeriodSustained: { midday: false }, periodCoverageHeadway: { midday: 256 }, maxGapByPeriod: { midday: 256 } });
    // CIV-2232: a wait over an hour from uneven trips is no number (Ryan, 2026-11-24): Irregular.
    expect(rowTrips(r, 'midday')).toMatchObject({ value: null, longestGap: 256, waitNotCadence: true });
    expect(rowTrips({ ...r, headwayByPeriodSustained: { midday: true } } as ShapeProperties, 'midday').value).toBe(13);
  });

  it('a row unsteady on its own trips reads its stretch where the stretch runs regularly (CTA 9 Ashland & 95th midday, CIV-1074 2a)', () => {
    // GTFS: the headsign's own 8 midday trips start at 13:04; every bus on 74th-95th comes every 10 (the stretch's 177 trips).
    const main = row({
      stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { midday: 13 }, headwayByPeriodSustained: { midday: false },
      periodCoverageHeadway: { midday: 256 }, maxGapByPeriod: { midday: 256 },
      stretchMeta: {
        main: { stops: 15, refStop: '6118', trips: 177, period: { midday: 10 }, maxGap: { midday: 10 }, noRegular: [] },
        tails: [{ refStop: '6049', stops: 70, km: 9, trips: 131, period: { midday: 10 }, noRegular: [] }],
      },
    });
    expect(rowTrips(main, 'midday')).toMatchObject({ value: 10, longestGap: 10 });
    // A stretch with no regular cadence in the period leaves the row its own full-window wait.
    const noRegular = { ...main, stretchMeta: { ...main.stretchMeta!, main: { ...main.stretchMeta!.main!, noRegular: ['midday'] } } } as ShapeProperties;
    // CIV-2232: over an hour from uneven trips, it reads Irregular.
    expect(rowTrips(noRegular, 'midday')).toMatchObject({ value: null, waitNotCadence: true });
  });

  it('a short burst never takes the shared stretch\'s number when the rest of the stretch runs less often (SEPTA 66 PM, CIV-1074)', () => {
    // GTFS: 7 Express trips 16:48-18:19 (gaps 12-24) on a stretch with locals every 12; pooled, the stretch reads 6. The card's
    // "Shared stretch every 6" row says that; the Express row keeps its own 12 and its own gap.
    const express = row({
      stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { pmPeak: 12 }, headwayByPeriodSustained: { pmPeak: false },
      periodCoverageHeadway: { pmPeak: 131 }, maxGapByPeriod: { pmPeak: 131 },
      stretchMeta: {
        main: { stops: 35, refStop: '21937', trips: 136, period: { pmPeak: 6 }, maxGap: { pmPeak: 12 }, noRegular: [] },
        tails: [{ refStop: '21910', stops: 12, km: 4, trips: 86, period: { pmPeak: 12 }, noRegular: [] }],
      },
    });
    expect(rowTrips(express, 'pmPeak')).toMatchObject({ value: 12, longestGap: 131 });
  });

  it('a row slower than its stretch reads one branch of it and keeps its own gap (Phoenix 35: 30 on a shared 15)', () => {
    const branch = row({
      stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { midday: 30 }, maxGapByPeriod: { midday: 32 },
      stretchMeta: { main: { stops: 50, refStop: 's', trips: 67, period: { midday: 15 }, maxGap: { midday: 16 } }, tails: [] },
    });
    expect(rowTrips(branch, 'midday')).toMatchObject({ value: 30, longestGap: 32 });
  });

  it('a tail on data without its period (public: it lives in the sections file) still takes its stretch\'s gap', () => {
    const tail = row({
      stretchRole: 'tail', stretchIndex: 1, headwayByPeriod: { midday: 20 }, maxGapByPeriod: { midday: 140 },
      stretchMeta: { main: null, tails: [{ refStop: 'a', stops: 3, km: 1, trips: 9 }, { refStop: 'b', stops: 5, km: 2, trips: 30, maxGap: { midday: 24 } }] },
    });
    expect(rowTrips(tail, 'midday').longestGap).toBe(24);
  });

  it('a row without stretch data reads its own value and its own gap', () => {
    expect(rowTrips(row({ headwayByPeriod: { pmPeak: 12 }, maxGapByPeriod: { pmPeak: 14 } }), 'pmPeak')).toMatchObject({ value: 12, longestGap: 14, noOwnService: false });
  });

  describe('#1239: a main stretch\'s row reads the number at the filter\'s stop', () => {
    // AC Transit 281 AM to NewPark Mall: one destination, steady every 63 at the stretch's stop, one 66 min gap sets the filter.
    const main = (over: Partial<ShapeProperties> = {}) => row({
      stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { amPeak: 60 }, maxGapByPeriod: { amPeak: 66 },
      departuresByHour: { 6: 1, 7: 2, 8: 1 }, stretchPeriodHeadway: { amPeak: 63 }, stretchPeriodSustained: { amPeak: true },
      directionFilterHeadwayByPeriod: { amPeak: 66 },
      stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: 66 }, maxGap: { amPeak: 66 } }, tails: [] },
      ...over,
    });

    it('the filter\'s own value, with no gap words under 1.5 times the spacing (281: every 66, the number the filter reads)', () => {
      expect(rowTrips(main(), 'amPeak')).toMatchObject({ value: 66, partPeriod: undefined });
    });

    it('CIV-6775: with only 3 buses from 6 to 9 AM, as the live 281 has, the same row gives no number (the card says its trips)', () => {
      expect(rowTrips(main({ departuresByHour: { 6: 1, 7: 1, 8: 1, 9: 1 } }), 'amPeak')).toMatchObject({ value: null, irregularPastHour: true });
    });

    // CIV-2171 (Ryan, 2026-11-23, "1"): the gap these words would name is over an hour (it sets a filter value over
    // PERIOD_COVERAGE_MAX_HEADWAY), so the row reads Runs irregularly instead of naming it.
    it('a gap at exactly 1.5 times the spacing would go into the words, so the row reads Runs irregularly; just under it, the filter\'s value', () => {
      const at = (gap: number) => main({ stretchPeriodHeadway: { amPeak: 44 }, directionFilterHeadwayByPeriod: { amPeak: gap }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: gap }, maxGap: { amPeak: gap } }, tails: [] } });
      // CIV-2232 (Ryan, 2026-11-24): evenly spaced trips past an hour read their gaps' range, so the row has a number again.
      expect(rowTrips(at(66), 'amPeak')).toMatchObject({ value: 66, partPeriod: undefined });
      expect(rowTrips(at(65), 'amPeak')).toMatchObject({ value: 65, partPeriod: undefined });
    });

    it('a gap at least 1.5 times the spacing and over an hour is never named: Runs irregularly', () => {
      const r = main({ stretchPeriodHeadway: { amPeak: 42 }, directionFilterHeadwayByPeriod: { amPeak: 65 }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: 65 }, maxGap: { amPeak: 65 } }, tails: [] } });
      // CIV-2232: its trips are evenly spaced (rule D), so it reads their range up to the longest gap, not Irregular.
      expect(rowTrips(r, 'amPeak')).toMatchObject({ value: 66, partPeriod: undefined });
    });

    it('the direction\'s filter value, not the stretch\'s pooled one (AC Transit 40 AM: 20 at the filter, the stretch 11)', () => {
      const r = main({ stretchPeriodHeadway: { amPeak: 20 }, directionFilterHeadwayByPeriod: { amPeak: 20 }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: 11 }, maxGap: { amPeak: 14 } }, tails: [] } });
      expect(rowTrips(r, 'amPeak').value).toBe(20);
    });

    it('a full-period wait no gap explains reads the stretch\'s spacing, never a bare number (AC Transit 22 Sunday midday: 30, not 168, #1268)', () => {
      const r = main({ stretchPeriodHeadway: { amPeak: 30 }, directionFilterHeadwayByPeriod: { amPeak: 168 }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: 30 }, maxGap: { amPeak: 32 } }, tails: [] } });
      expect(rowTrips(r, 'amPeak')).toMatchObject({ value: 30, partPeriod: undefined });
    });

    it('the same row reads the branch\'s edge where the data has it (CIV-1241: every 30 until 9:18 PM, on data without the edge\'s stretch)', () => {
      const r = main({ stretchPeriodHeadway: { amPeak: 30 }, directionFilterHeadwayByPeriod: { amPeak: 168 }, stretchPeriodEdge: { amPeak: { until: 1278, every: 30 } }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: 30 }, maxGap: { amPeak: 32 } }, tails: [] } });
      expect(rowTrips(r, 'amPeak').partPeriod).toBe('every 30 min until 9:18 PM');
    });

    it('an edge goes only on the rows that cover its stretch (#1276)', () => {
      const edge = { amPeak: { until: 1075, every: 30, stretch: 3 as const } };
      // TTC 110 weekday PM: the branch via 30th Street covers tail 3; the other branch rows and the main row do not.
      const via30th = row({ stretchRole: 'tail', stretchIndex: 1, stretchCovers: ['main', 1, 3], stretchPeriodEdge: edge, headwayByPeriod: { amPeak: 30 } });
      const islington = row({ stretchRole: 'tail', stretchIndex: 2, stretchCovers: ['main', 2], stretchPeriodEdge: edge, headwayByPeriod: { amPeak: 15 } });
      expect(rowTrips(via30th, 'amPeak').partPeriod).toBe('every 30 min until 5:55 PM');
      expect(rowTrips(islington, 'amPeak').partPeriod).toBeUndefined();
      // AC Transit 22 Sunday midday: the edge is a branch no drawn row covers, so the main row keeps "every 30" with no end time.
      const ac22 = main({ stretchPeriodHeadway: { amPeak: 30 }, directionFilterHeadwayByPeriod: { amPeak: 168 }, stretchCovers: ['main'], stretchPeriodEdge: { amPeak: { until: 732, every: 30, stretch: 0 } }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 4, period: { amPeak: 30 }, maxGap: { amPeak: 32 } }, tails: [] } });
      expect(rowTrips(ac22, 'amPeak')).toMatchObject({ value: 30, partPeriod: undefined });
      // A variant covers nothing.
      expect(rowTrips(row({ stretchRole: 'variant', stretchPeriodEdge: { amPeak: { until: 732, every: 30, stretch: 'main' } } }), 'amPeak').partPeriod).toBeUndefined();
    });

    it('a row whose trips are only some of the stretch\'s keeps its own (SEPTA 19 Saturday midday: 120 on a stretch every 63)', () => {
      const r = main({ headwayByPeriod: { amPeak: 120 }, stretchPeriodHeadway: { amPeak: 63 }, stretchMeta: { main: { stops: 30, refStop: 's', trips: 8, period: { amPeak: 63 }, maxGap: { amPeak: 66 } }, tails: [] } });
      expect(rowTrips(r, 'amPeak').value).toBe(120);
      // CIV-6775: with 3 buses, as the live 19 has at midday, it gives no number, and still never the stretch's 63.
      expect(rowTrips({ ...r, departuresByHour: { 6: 1, 7: 1, 8: 1 } }, 'amPeak').value).toBeNull();
    });

    it('a late start or early end keeps its own reading (A2), and the pooling reads the row\'s own trips', () => {
      expect(rowTrips(main({ stretchPeriodEdge: { amPeak: { from: 480, every: 63 } } }), 'amPeak').value).toBe(60);
      expect(rowTrips(main(), 'amPeak', { ownTrips: true }).value).toBe(60);
    });
  });
});

describe('rowTrips reads the stretch\'s own values where it publishes them (CIV-995 b)', () => {
  const rows = { cadence: { midday: 5, amPeak: 10 }, longestGap: { midday: 9, amPeak: 14 }, consistent: ['midday'], hourly: { 12: 5, 13: 6 } };
  // TTC 927 shape: one destination's own trips every 10, the shared stretch every 5.
  const main = row({ stretchRole: 'main', stretchIndex: 0, headwayByPeriod: { midday: 10, amPeak: 12 }, maxGapByPeriod: { midday: 30, amPeak: 20 }, headwayByPeriodSustained: { midday: true, amPeak: false },
    headwayByHour: { 12: 10 }, departuresByHour: { 12: 30 }, stretchRowPeriods: ['midday', 'amPeak'], stretchMeta: { main: { stops: 8, refStop: 's', trips: 120, rows }, tails: [] } } as Partial<ShapeProperties>);

  it('value, longest gap and steadiness come from every trip on the stretch', () => {
    expect(rowTrips(main, 'midday')).toMatchObject({ value: 5, longestGap: 9 });
  });
  it('an unsteady stretch period still takes the settled path (its cadence, not the row\'s own)', () => {
    expect(rowTrips(main, 'amPeak').longestGap).toBe(14);
  });
  it('the hovered hour reads the stretch\'s hour', () => {
    const v = routeCardRowValue(main, { period: 'midday', hoveredHour: 13, stretchMode: true, noRegularService: false, maxHeadway: Infinity });
    expect(v.displayH).toBe(6);
  });
  it('a row whose trips don\'t all run the stretch in the period keeps its own (TTC 73 to Royal York)', () => {
    expect(rowTrips(row({ ...main, stretchRowPeriods: ['amPeak'] } as Partial<ShapeProperties>), 'midday').value).toBe(10);
  });
  it('the row\'s display guards apply to the stretch value: an infrequent row, steady and even, whose longest gap is over 1.5x its number keeps its own', () => {
    // 40 with one 65 gap passes the settled steadiness test (65 < 1.7 x 40) and is what the pipeline can publish.
    const inf = row({ ...main, tier: 'infrequent', stretchMeta: { main: { stops: 8, refStop: 's', trips: 120, rows: { ...rows, cadence: { midday: 40 }, longestGap: { midday: 65 } } }, tails: [] } } as Partial<ShapeProperties>);
    // Its own reading is what it was before (here the own guard refuses its own 10 beside a 30 gap too).
    expect(rowTrips(inf, 'midday').value).toBe(rowTrips(row({ ...inf, stretchRowPeriods: [] } as Partial<ShapeProperties>), 'midday').value);
    expect(rowTrips(inf, 'midday').value).not.toBe(40);
    const v = routeCardRowValue(inf, { period: 'midday', hoveredHour: 12, stretchMode: true, noRegularService: false, maxHeadway: Infinity });
    expect(v.displayH).not.toBe(5);
  });
  it('lists and the stop card keep the row\'s own trips (stretchValues false)', () => {
    expect(routeCardRowValue(main, { period: 'midday', hoveredHour: null, stretchMode: true, noRegularService: false, maxHeadway: Infinity, stretchValues: false }).displayH).toBe(10);
  });
  it('older data without the rows keeps the row\'s own values', () => {
    const old = row({ ...main, stretchMeta: { main: { stops: 8, refStop: 's', trips: 120 }, tails: [] } } as Partial<ShapeProperties>);
    expect(rowTrips(old, 'midday').value).toBe(10);
  });
});

describe('a row that starts or stops inside the period says when (CIV-1959 follow-up; CIV-1241, CIV-1411, #934)', () => {
  // Brooklyn B35 to McDonald Av, weekday AM peak: nothing 6-7 AM, then every 8-11 from 7:17. Its full-window wait is 77.
  const b35 = row({
    headsign: 'McDONALD AV via CHURCH AV', stretchRole: 'tail', stretchIndex: 1, headwayByPeriod: { amPeak: 8 }, headwayByPeriodSustained: { amPeak: false },
    periodCoverageHeadway: { amPeak: 77 }, maxGapByPeriod: { amPeak: 13 }, rowPeriodEdge: { amPeak: { from: 437, every: 11 } },
  } as Partial<ShapeProperties>);
  const ctx = { period: 'amPeak' as const, hoveredHour: null, stretchMode: true, noRegularService: false, maxHeadway: Infinity };

  it('with the branch readings on, the row reads "every 11 min from 7:17 AM", never "every 77"', () => {
    expect(rowTrips(b35, 'amPeak', { branchReadings: true })).toMatchObject({ value: 77, partPeriod: 'every 11 min from 7:17 AM', partPeriodEvery: 11 });
    const v = routeCardRowValue(b35, { ...ctx, branchReadings: true });
    expect(v.headwayLabel).toBe('every 11 min from 7:17 AM');
    expect(v.shownHeadway).toBe(11);
    // CIV-1411: card wording only. The row's wait (the colour and the filter's number) is unchanged.
    expect(v.headway).toBe(77);
  });
  it('a branch that stops at 12:16 reads "every 30 min until 12:16 PM"', () => {
    const stops = row({ ...b35, headwayByPeriod: { midday: 30 }, headwayByPeriodSustained: { midday: false }, periodCoverageHeadway: { midday: 164 }, rowPeriodEdge: { midday: { until: 736, every: 30 } } } as Partial<ShapeProperties>);
    expect(rowTrips(stops, 'midday', { branchReadings: true }).partPeriod).toBe('every 30 min until 12:16 PM');
  });
  it('a steady row that starts late reads "from" too (SEPTA 22 to Warminster, weekday midday: every 58 from 10:07, wait 67), the wait stays its colour', () => {
    const w = row({ headsign: 'Warminster', stretchRole: 'tail', stretchIndex: 0, headwayByPeriod: { midday: 58 }, headwayByPeriodSustained: { midday: true }, periodCoverageHeadway: { midday: 67 }, maxGapByPeriod: { midday: 67 }, rowPeriodEdge: { midday: { from: 607, every: 58 } } } as Partial<ShapeProperties>);
    expect(rowTrips(w, 'midday', { branchReadings: true })).toMatchObject({ value: 58, partPeriod: 'every 58 min from 10:07 AM', partPeriodEvery: 58 });
    expect(rowTrips(w, 'midday').partPeriod).toBeUndefined();
  });
  it('a row with steady service and one gap keeps the card\'s usual words, never the gap as its number (GO 21C: every 28, one 55 gap)', () => {
    const g = row({ headsign: '21C', stretchRole: 'tail', stretchIndex: 3, headwayByPeriod: { evening: 30 }, headwayByPeriodSustained: { evening: false }, periodCoverageHeadway: { evening: 55 }, maxGapByPeriod: { evening: 55 }, rowPeriodGap: { evening: { every: 28, gap: 55 } } } as Partial<ShapeProperties>);
    expect(rowTrips(g, 'evening', { branchReadings: true })).toMatchObject({ value: 55, partPeriod: 'every 28 min, with one 55 min gap', partPeriodEvery: 28 });
    expect(rowTrips(g, 'evening').partPeriod).toBeUndefined();
  });
  it('a row with steady service and two long waits names both (CIV-5029, Ryan 2026-12-10: "A card names up to two long waits")', () => {
    const g = row({ headsign: '21C', stretchRole: 'tail', stretchIndex: 3, headwayByPeriod: { evening: 30 }, headwayByPeriodSustained: { evening: false }, periodCoverageHeadway: { evening: 58 }, maxGapByPeriod: { evening: 58 }, rowPeriodGap: { evening: { every: 32, gap: 58, gaps: [58, 48] } } } as Partial<ShapeProperties>);
    expect(rowTrips(g, 'evening', { branchReadings: true })).toMatchObject({ value: 58, partPeriod: 'every 32 min, with gaps of 48 and 58 min', partPeriodEvery: 32 });
    // Words only: the number is the one the row reads without the reading.
    const without = rowTrips({ ...g, rowPeriodGap: undefined }, 'evening', { branchReadings: true });
    expect(rowTrips(g, 'evening', { branchReadings: true }).value).toBe(without.value);
    expect(rowRuleWords(rowTrips(g, 'evening', { branchReadings: true }))).toBe(without.partPeriod);
    const same = row({ ...g, periodCoverageHeadway: { evening: 35 }, maxGapByPeriod: { evening: 35 }, rowPeriodGap: { evening: { every: 23, gap: 35, gaps: [35, 35] } } } as Partial<ShapeProperties>);
    expect(rowTrips(same, 'evening', { branchReadings: true }).partPeriod).toBe('every 23 min, with two 35 min gaps');
  });
  it('one gap over an hour is never named: the row reads Runs irregularly (CIV-2171, as #773\'s gap words)', () => {
    const g = row({ headsign: '21C', stretchRole: 'tail', stretchIndex: 3, headwayByPeriod: { evening: 30 }, headwayByPeriodSustained: { evening: false }, periodCoverageHeadway: { evening: 75 }, maxGapByPeriod: { evening: 75 }, rowPeriodGap: { evening: { every: 28, gap: 75 } } } as Partial<ShapeProperties>);
    expect(rowTrips(g, 'evening', { branchReadings: true })).toMatchObject({ value: null, partPeriod: undefined, waitNotCadence: true });
    // A gap of exactly an hour keeps its words.
    const hour = row({ ...g, periodCoverageHeadway: { evening: 60 }, maxGapByPeriod: { evening: 60 }, rowPeriodGap: { evening: { every: 28, gap: 60 } } } as Partial<ShapeProperties>);
    expect(rowTrips(hour, 'evening', { branchReadings: true }).partPeriod).toBe('every 28 min, with one 60 min gap');
  });
  it('a main stretch with two long waits names both on the row, words only (CIV-5037)', () => {
    const m = row({ headsign: 'Main', stretchRole: 'main', headwayByPeriod: { midday: 20 }, headwayByPeriodSustained: { midday: true }, periodCoverageHeadway: { midday: 50 }, maxGapByPeriod: { midday: 50 }, stretchPeriodTwoGaps: { midday: { every: 20, gaps: [40, 50] } } } as Partial<ShapeProperties>);
    const before = rowTrips({ ...m, stretchPeriodTwoGaps: undefined }, 'midday');
    const after = rowTrips(m, 'midday');
    expect(after.partPeriod).toBe('every 20 min, with gaps of 40 and 50 min');
    expect(after.value).toBe(before.value);
    // A row whose number is not the stretch's usual wait keeps today's reading.
    const other = row({ ...m, stretchPeriodTwoGaps: { midday: { every: 18, gaps: [40, 50] } } } as Partial<ShapeProperties>);
    expect(rowTrips(other, 'midday')).toEqual(before);
    // A row whose own longest wait is longer than the stretch's two keeps today's reading (exo L'Assomption 400 PM peak: own 40,
    // the stretch's 29 and 30).
    const longer = row({ ...m, maxGapByPeriod: { midday: 60 }, periodCoverageHeadway: { midday: 60 } } as Partial<ShapeProperties>);
    expect(rowTrips(longer, 'midday').partPeriod).toBe(rowTrips({ ...longer, stretchPeriodTwoGaps: undefined }, 'midday').partPeriod);
  });
  it('a main stretch\'s one-gap words over an hour read Runs irregularly too (CIV-2171: D6, "every 5 min, with one 169 min gap")', () => {
    const m = row({ headsign: 'Main', stretchRole: 'main', headwayByPeriod: { late: 5 }, headwayByPeriodSustained: { late: false }, periodCoverageHeadway: { late: 169 }, maxGapByPeriod: { late: 169 }, stretchPeriodGap: { late: { every: 5, gap: 169 } }, stretchPeriodSustained: { late: false } } as Partial<ShapeProperties>);
    expect(rowTrips(m, 'late')).toMatchObject({ value: null, partPeriod: undefined, waitNotCadence: true });
  });
  it('with the switch off (or on data without the field) the row reads exactly what it read before', () => {
    // CIV-2232: under 4 of its own trips in a period whose wait is over an hour, no number.
    expect(rowTrips(b35, 'amPeak')).toMatchObject({ value: null, partPeriod: undefined });
    expect(rowTrips(b35, 'amPeak', { branchReadings: false }).partPeriod).toBeUndefined();
    const noField = row({ ...b35, rowPeriodEdge: undefined } as Partial<ShapeProperties>);
    expect(rowTrips(noField, 'amPeak', { branchReadings: true })).toMatchObject({ value: null, partPeriod: undefined });
  });
});

describe('rowOwnTreatment (Ryan: 3 or more evenly spaced trips get a number; a branch\'s own trips decide it)', () => {
  const even = row({ headsign: 'Forest Hills', stretchRole: 'tail', stretchIndex: 0, headwayByPeriod: { evening: 27 }, headwayByPeriodSustained: { evening: true }, periodCoverageHeadway: { evening: 42 }, maxGapByPeriod: { evening: 42 }, departuresByHour: { 19: 2, 20: 2, 21: 2, 22: 2 } } as Partial<ShapeProperties>);
  it('even own trips read their spacing (steady, within an hour), or their wait when unsteady, with from / until when they start or stop inside', async () => {
    const { rowOwnTreatment } = await import('../../../shared/rowTrips');
    expect(rowOwnTreatment(even, 'evening')).toEqual({ t: 'reading', v: 27 });
    expect(rowOwnTreatment({ ...even, headwayByPeriodSustained: { evening: false } } as ShapeProperties, 'evening')).toEqual({ t: 'reading', v: 42 });
    expect(rowOwnTreatment({ ...even, rowPeriodEdge: { evening: { until: 1300, every: 27 } } } as ShapeProperties, 'evening')).toEqual({ t: 'tail', v: 27, every: 27, until: 1300 });
  });
  it('under 3 trips, an uneven list or no service of its own give nothing', async () => {
    const { rowOwnTreatment } = await import('../../../shared/rowTrips');
    expect(rowOwnTreatment({ ...even, departuresByHour: { 19: 1, 20: 1 } } as ShapeProperties, 'evening')).toBeNull();
    expect(rowOwnTreatment({ ...even, maxGapByPeriod: { evening: 120 } } as ShapeProperties, 'evening')).toBeNull();
    expect(rowOwnTreatment({ ...even, noOwnServiceByPeriod: ['evening'] } as ShapeProperties, 'evening')).toBeNull();
  });
});
