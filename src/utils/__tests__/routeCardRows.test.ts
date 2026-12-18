import { branchHourStack } from '../../../shared/hourChartModel';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { formatPeriodRangeLong, TIME_PERIODS } from '../../../shared/config';
import { noServiceInPeriodText } from '../../../shared/noticeCopy';
import { buildRouteCardModel, matchesHoveredBranch, reportRowValueText, rowIsHovered, sharedIsHovered } from '../../../shared/routeCardRows';

const row = (directionId: number, headsign: string, midday: number, routeVariant?: string) => ({
  routeId: '52', routeShortName: '52', directionId, headsign, tier: '15', headway: midday,
  headwayByPeriod: { midday }, ...(routeVariant ? { routeVariant } : {}),
}) as unknown as ShapeProperties;

const model = (directions: ShapeProperties[]) => buildRouteCardModel({
  directions,
  routeShortName: '52',
  routeLongName: 'Lawrence West',
  directionGroups: [0, 1].map(dirId => ({ dirId, realTier: directions.filter(d => d.directionId === dirId), span: [] })),
  period: 'midday',
  maxHeadway: Infinity,
  nightView: false,
  stableColors: false,
  hideSpan: false,
});

describe('route card rows, built once (CIV-987)', () => {
  const directions = [row(0, 'Pearson Airport', 17), row(0, 'Westwood', 24, 'from Westwood'), row(1, 'Lawrence West Station', 20)];

  it('gives every row a stable id and the hover it sends', () => {
    const m = model(directions);
    expect(m.groups.flatMap(g => g.rows.map(r => r.id))).toEqual([
      '0:0:pearson airport:', '0:1:westwood:from westwood', '1:0:lawrence west station:',
    ]);
    expect(m.groups[0].rows[1].hover).toEqual({ directionId: 0, headsign: 'Westwood', routeVariant: 'from Westwood' });
    expect(model(directions).groups.flatMap(g => g.rows.map(r => r.id))).toEqual(m.groups.flatMap(g => g.rows.map(r => r.id)));
  });

  it('reads each row value once for the hour under the pointer or none', () => {
    const shown = model(directions).groups[0].rows[0].display(null);
    expect(shown.value.headway).toBe(17);
    expect(shown.singleLine).toBe(true);
  });

  it('matches hover by direction, destination and pattern (#1064), and keeps the shared row to itself', () => {
    const m = model(directions);
    const westwood = m.groups[0].rows[1];
    expect(rowIsHovered(westwood.hover, westwood)).toBe(true);
    expect(rowIsHovered({ directionId: 1, headsign: 'Westwood' }, westwood)).toBe(false);
    expect(matchesHoveredBranch({ headsign: 'Westwood', routeVariant: 'via Dixon' }, 'Westwood', 'from Westwood')).toBe(false);
    expect(rowIsHovered({ directionId: 0, headsigns: ['Westwood'], isCore: true }, westwood)).toBe(false);
    expect(sharedIsHovered({ directionId: 0, isCore: true }, 0)).toBe(true);
  });

  it('writes the issue report from the rows the card shows (#1230)', () => {
    // CIV-4165: the Shared stretch value is the main stretch's own (stretchMeta.main), no longer the branches' waits added up.
    const main = { stops: 20, refStop: 's', trips: 60, period: { midday: 10 } };
    const m = model(directions.map(d => (d.directionId === 0 ? { ...d, stretchMeta: { main, tails: [] } } as unknown as ShapeProperties : d)));
    // The card's Combined row is in the report too, with the value the card shows.
    expect(m.groups[0].shared).toMatchObject({ label: 'Shared stretch', headway: 10 });
    expect(m.reportServiceLines).toEqual([
      '- Shared stretch every 10 min; each branch every 17–24 min',
      '- to Pearson Airport: every 17 min',
      '- from Westwood to Westwood: every 24 min',
      '- to Lawrence West Station: every 20 min',
    ]);
  });

  it('reports a row the card reads as limited with the card\'s word', () => {
    // It runs in the period (the direction's coverage) but has no cadence of its own.
    const limited = { ...row(0, 'Pearson Airport', 17), headway: null, headwayByPeriod: {}, worstDirectionPeriodCoverageHeadway: { midday: 90 } } as unknown as ShapeProperties;
    const [first] = model([limited, row(1, 'Lawrence West Station', 20)]).groups[0].rows;
    expect(first.display(null).value.isLimited).toBe(true);
    // CIV-1251: in a time period a row with no number reads Irregular, whichever check found it.
    expect(reportRowValueText(first)).toBe('Irregular');
  });
});

describe('#1277: a period the route runs only part of shows the rows that say when', () => {
  // AC Transit 14 weekday late: no filter value, the route does not run through the period; each direction runs until 12:22 AM.
  const late = (directionId: number, headsign: string, edge?: { until: number; every: number }) => ({
    routeId: '14', routeShortName: '14', directionId, headsign, tier: '30', headway: 30, stretchRole: 'main', stretchIndex: 0,
    headwayByPeriod: { late: 30 }, periodCoverageHeadway: { late: 120 },
    routeFilterHeadwayByPeriod: { late: null }, routeRunsByPeriod: { late: false }, directionFilterHeadwayByPeriod: { late: null },
    ...(edge ? { stretchPeriodEdge: { late: edge } } : {}),
  }) as unknown as ShapeProperties;
  const build = (directions: ShapeProperties[]) => buildRouteCardModel({
    directions, routeShortName: '14', routeLongName: '', period: 'late', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    directionGroups: [0, 1].map(dirId => ({ dirId, realTier: directions.filter(d => d.directionId === dirId), span: [] })),
  });

  it('shows the rows with an until or from time, and no others', () => {
    const m = build([late(0, 'West Oakland BART', { until: 1462, every: 30 }), late(1, 'Fruitvale BART')]);
    expect(m.doesNotRun).toBe(false);
    expect(m.groups.flatMap(g => g.rows.map(r => r.display(null).value.headwayLabel))).toEqual(['every 30 min until 12:22 AM']);
  });

  it('with no row saying when, the route still does not run', () => {
    const m = build([late(0, 'West Oakland BART'), late(1, 'Fruitvale BART')]);
    expect([m.doesNotRun, m.groups.length]).toEqual([true, 0]);
  });
});

describe('CIV-1251 row 8: branches that take turns on a shared stretch that starts late', () => {
  // TTC 110 Sunday AM southbound: no filter value; the shared stretch every 15 from 8:07, Kipling's own trips every 30 from 7:29.
  const meta = { main: { stops: 10, refStop: 'm', trips: 60, edge: { amPeak: { from: 487, every: 15 } } }, tails: [{ refStop: 'a', stops: 5, km: 2, trips: 30 }, { refStop: 'b', stops: 5, km: 2, trips: 30, edge: { amPeak: { from: 449, every: 30 } } }] };
  const tail = (headsign: string, stretchIndex: number) => ({
    routeId: '110', routeShortName: '110', directionId: 0, headsign, tier: '30', headway: 30, stretchRole: 'tail', stretchIndex,
    stretchCovers: ['main', stretchIndex], stretchMeta: meta, headwayByPeriod: { amPeak: 30 }, departuresByHour: { 7: 1, 8: 2 },
    routeFilterHeadwayByPeriod: { amPeak: null }, routeRunsByPeriod: { amPeak: false }, directionFilterHeadwayByPeriod: { amPeak: null },
    stretchPeriodEdge: { amPeak: { from: 487, every: 15, stretch: 'main' } },
  }) as unknown as ShapeProperties;
  const directions = [tail('Long Branch', 0), tail('Kipling and Lake Shore', 1)];
  const m = buildRouteCardModel({
    directions, routeShortName: '110', routeLongName: '', period: 'amPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    directionGroups: [{ dirId: 0, realTier: directions, span: [], directionFeatures: directions }],
  });

  it('the Shared stretch row says when the shared stretch runs; each branch row only its own trips', () => {
    expect(m.groups[0].shared).toMatchObject({ label: 'Shared stretch', headway: 15, edgeText: 'every 15 min from 8:07 AM' });
    expect(m.groups[0].rows.map(r => [r.label, r.display(null).value.headwayLabel])).toEqual([['to Kipling and Lake Shore', 'every 30 min from 7:29 AM']]);
  });
});

describe('CIV-1251 review: one word for a row with no number', () => {
  const build = (nightView: boolean, period: 'midday' | 'all', extra: Record<string, unknown> = {}) => {
    const d = { ...row(0, 'Pearson Airport', 17), ...extra } as unknown as ShapeProperties;
    return buildRouteCardModel({
      directions: [d], routeShortName: '52', routeLongName: '', period, maxHeadway: Infinity, nightView, stableColors: false, hideSpan: false,
      directionGroups: [{ dirId: 0, realTier: [d], span: [] }],
    });
  };
  it('the Night card reads "Runs irregularly overnight" for every row with no number, from one function', () => {
    const m = build(true, 'midday');
    expect([m.noRegularLabel, m.limitedWord]).toEqual(['Runs irregularly overnight', 'Runs irregularly overnight']);
  });
  it('a time period reads "Irregular" for both checks', () => {
    const m = build(false, 'midday');
    expect([m.noRegularLabel, m.limitedWord]).toEqual(['Irregular', 'Irregular']);
  });
  it('has no All day words (CIV-1279): no Part-time or "limited" row, even if a caller passes All day', () => {
    const m = build(false, 'all', { routeAllDayHeadway: 999999, routeHasLimitedDirection: true });
    expect([m.noRegularLabel, m.limitedWord]).toEqual(['Irregular', 'Irregular']);
  });
});

describe('plain route number beside a lettered row (CIV-3036)', () => {
  // TTC 504 King: the replacement bus is 504C; the streetcar rows to Dundas West and Broadview mix 504 with a few 504A/504B
  // trips, so they carry no letter. Ryan picked 1: they lead with the plain route number.
  const king = (directionId: number, headsign: string, midday: number, branchCode?: string) => ({
    routeId: '504', routeShortName: '504', directionId, headsign, tier: '10', headway: midday,
    headwayByPeriod: { midday }, ...(branchCode ? { branchCode } : {}),
  }) as unknown as ShapeProperties;
  const card = (directions: ShapeProperties[]) => buildRouteCardModel({
    directions, routeShortName: '504', routeLongName: 'King',
    directionGroups: [0, 1].map(dirId => ({ dirId, realTier: directions.filter(d => d.directionId === dirId), span: [] })),
    period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  }).groups.map(g => g.rows.map(r => r.label));

  it('labels the unlettered row with the route number when another row in its direction has a letter', () => {
    expect(card([king(1, 'Roncesvalles', 5, '504C'), king(1, 'Dundas West', 10)])[1]).toEqual(['504C · to Roncesvalles', '504 · to Dundas West']);
  });

  it("names each bus in the hour chart's key as its row does (CIV-6260)", () => {
    const row = (headsign: string, branchCode?: string, branchLetter?: false) => ({ ...king(1, headsign, 30, branchCode), headwayByHour: { 19: 30 }, ...(branchLetter === false ? { branchLetter } : {}) }) as unknown as ShapeProperties;
    // An agency whose settings turn the names off keeps the key's words as they are.
    expect(branchHourStack([row('Roncesvalles', '504C', false), row('Dundas West', undefined, false)], 19).map(s => s.label)).toEqual(['Roncesvalles', 'Dundas West']);
    expect(branchHourStack([row('Mplwd Mall', '504M'), row('Dwtn St Paul')], 19).map(s => s.label)).toEqual(['504M · Mplwd Mall', '504 · Dwtn St Paul']);
    expect(branchHourStack([row('Broadview'), row('Distillery')], 19).map(s => s.label)).toEqual(['Broadview', 'Distillery']);
  });

  it('leaves a direction with no lettered row as it was', () => {
    expect(card([king(0, 'Broadview', 10), king(0, 'Distillery', 8)])[0]).toEqual(['to Broadview', 'to Distillery']);
  });
});

describe('a direction with no trips of its own in the period (#2103, CIV-3800)', () => {
  // STM 480 style: every Sud trip runs in the morning, Nord runs in the PM peak.
  const dir = (directionId: number, headsign: string, headwayByPeriod: Record<string, number>, departuresByHour: Record<string, number>) => ({
    routeId: '480', routeShortName: '480', directionId, headsign, tier: '30', headway: null,
    headwayByPeriod, departuresByHour, departuresInDay: Object.values(departuresByHour).reduce((a, b) => a + b, 0),
  }) as unknown as ShapeProperties;
  const directions = [dir(0, 'Nord', { pmPeak: 22 }, { 15: 3, 16: 3, 17: 3 }), dir(1, 'Sud', { amPeak: 20 }, { 7: 3, 8: 3 })];
  const card = (period: 'pmPeak' | 'amPeak') => buildRouteCardModel({
    directions, routeShortName: '480', routeLongName: null,
    directionGroups: [0, 1].map(dirId => ({ dirId, realTier: directions.filter(d => d.directionId === dirId), span: [] })),
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });

  it('keeps the row and says there are no trips in the period, instead of a blank row', () => {
    const sud = card('pmPeak').groups[1];
    expect(sud.hasVisibleRows).toBe(true);
    const shown = sud.rows[0].display(null);
    expect(shown.value.isLimited).toBe(true);
    const pm = TIME_PERIODS.find(p => p.key === 'pmPeak')!;
    expect(shown.limitedLabel).toBe(noServiceInPeriodText(formatPeriodRangeLong(pm.startHour, pm.endHour)));
    expect(card('pmPeak').reportServiceLines).toContain('- to Sud: ' + shown.limitedLabel);
  });

  it('leaves the row alone in a period it runs', () => {
    expect(card('amPeak').groups[1].rows[0].display(null).limitedLabel).toBeUndefined();
  });
});

/** CIV-3802: GO Lakeshore West toward Aldershot, PM peak. The steadiness test withholds the main stretch's figure, so the named Aldershot row reads "Irregular", not the hourly trains that end there. */
describe('named end-section rows with no figure (CIV-3802)', () => {
  const pieceReadings = { pieces: [
    { kind: 'trunk', index: 0, stopCount: 11, refStop: 'CL', periods: { pmPeak: { t: 'limited' } } },
    { kind: 'branch', index: 0, stopCount: 1, refStop: 'WR', periods: { pmPeak: { t: 'reading', v: 62 } } },
    { kind: 'branch', index: 1, stopCount: 1, refStop: 'CF', periods: { pmPeak: { t: 'limited' } } },
  ] };
  const named = (headsign: string, stretchRole: string, stretchIndex: number, pm: number | null) => ({
    routeId: 'LW', routeShortName: 'LW', directionId: 0, headsign, tier: '60', headway: pm ?? undefined,
    headwayByPeriod: pm == null ? {} : { pmPeak: pm }, stretchNamedRow: true, stretchRole, stretchIndex, pieceReadings,
  }) as unknown as ShapeProperties;
  const rows = () => {
    const directions = [named('Aldershot GO', 'main', 0, 60), named('West Harbour GO', 'tail', 0, 62), named('Confederation GO', 'tail', 1, null)];
    return buildRouteCardModel({
      directions, routeShortName: 'LW', routeLongName: 'Lakeshore West',
      directionGroups: [{ dirId: 0, realTier: directions, span: [] }],
      period: 'pmPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false, branchReadings: true,
    }).groups[0].rows;
  };

  it('Aldershot and Confederation read Irregular, West Harbour every 62', () => {
    const [aldershot, westHarbour, confederation] = rows().map(r => r.display(null));
    expect(aldershot.limitedLabel).toBe('Irregular');
    expect(aldershot.value.headway).toBeUndefined();
    expect(westHarbour.value.headway).toBe(62);
    expect(westHarbour.value.isLimited).toBe(false);
    expect(confederation.limitedLabel).toBe('Irregular');
  });
});
