/**
 * CIV-8259 (Strategy, 2027-01-02): an on-demand route gives no wait on its card or in Atlas Studio, whichever saved figure a reader uses. CIV-2960's
 * fix listed the figures to delete, and the card came to read others, so every place a card can read one is planted here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PERIOD_KEYS, SPARKLINE_HOURS } from '../config';
import { directionHourTrips, routeHourModel, stackBranches } from '../hourChartModel';
import { clearOnDemandWaits } from '../onDemandRoute';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { cardChartReadings } from '../routeCardHoverRows';
import { buildRouteCardModel } from '../routeCardModel';
import { cardGroupLines } from '../routeCardRowHelpers';
import { buildCurrentRoute } from '../routeCardRoute';
import { routeListDisplay } from '../routeListDisplay';
import { hasTripInPeriod } from '../routeRuns';
import { hasDirectionPeriodService } from '../rowHeadwayRules';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';

type Row = Record<string, unknown>;
const FIXTURE = (JSON.parse(readFileSync(new URL('./fixtures/on-demand-8259.json', import.meta.url), 'utf8')) as { rows: Array<{ agency: string; properties: Row }> }).rows;
const rowsOf = (route: string): Row[] => structuredClone(FIXTURE.filter(r => r.properties.routeShortName === route).map(r => r.properties));
const PERIODS = PERIOD_KEYS.filter(k => k !== 'overnight');

/** Every wait the card shows for a route's rows, in its rows and its bars, and the trips its bars say; `load` is the step that loads rows. */
function card(rows: Row[], load: (f: Array<{ properties: Row }>) => void = normalizeRouteFilterFeatures) {
  const features = rows.map(properties => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties })) as unknown as GeoJSON.Feature[];
  load(features as never);
  const waits: string[] = [], words: string[] = [];
  let trips = 0;
  for (const period of PERIODS) {
    const route = buildCurrentRoute(`x::${rows[0].routeId}`, { x: { type: 'FeatureCollection', features } }, 'Weekday', period);
    if (!route) continue;
    const directionGroups = buildDirectionGroups(route, period);
    const input = { agencyFeatures: features, period, maxHeadway: Infinity, nightView: false, directionGroups };
    const model = buildRouteCardModel({ routeShortName: route.routeShortName ?? null, routeLongName: route.routeLongName ?? null, directions: route.directions, ...input, stableColors: false, hideSpan: false });
    for (const g of model.groups) {
      // A shared line with no wait to name says a word, and nothing reads its `headway` (CardSharedRow.irregular).
      if (g.shared && !g.shared.irregular) waits.push(`${period} shared ${g.shared.headway}`);
      for (const s of g.spanRows) words.push(`${period} ${s.label}: limited`);
      for (const r of g.rows) {
        const { value } = r.display(null);
        if (value.headway != null) waits.push(`${period} ${r.label} ${value.headway}`);
        words.push(`${period} ${r.label}: ${value.headway ?? (value.isLimited ? 'limited' : value.rowNoRegular ? 'irregular' : 'blank')}`);
      }
    }
    const readings = cardChartReadings(route, input as never);
    const hours = routeHourModel({ groups: model.displayGroups, directions: route.directions, primaryMultiBranch: model.primaryMultiBranch, period, hours: SPARKLINE_HOURS, readingOf: g => readings.of(g, period) });
    for (const h of SPARKLINE_HOURS) {
      if (hours.defaultMerged[h] != null) waits.push(`${period} bar ${h} ${hours.defaultMerged[h]}`);
      trips += Math.max(0, ...model.displayGroups.map(g => directionHourTrips(g.dirId, stackBranches(g), h, readings.headlineIn)));
    }
  }
  return { waits, words, trips };
}
const noRule = (features: Array<{ properties: Row }>) => { for (const f of features) delete f.properties.onDemand; normalizeRouteFilterFeatures(features as never); };

describe.each(['A400', 'T-20', 'CS8'])('booked route %s', route => {
  it('gives no wait in its rows or its bars, and its bars still have trips', () => {
    const { waits, trips } = card(rowsOf(route));
    expect(waits).toEqual([]);
    expect(trips).toBeGreaterThan(0);
  });
  it('gave one without the rule', () => {
    expect(card(rowsOf(route), noRule).waits.length).toBeGreaterThan(0);
  });
});

describe('a wait planted in any one place', () => {
  const every = Object.fromEntries(PERIODS.map(k => [k, 30])), hourly = Object.fromEntries(SPARKLINE_HOURS.map(h => [h, 30]));
  const edge = Object.fromEntries(PERIODS.map(k => [k, { until: 22 * 60, every: 30 }]));
  const stretch = (over: Row) => (p: Row) => { const meta = p.stretchMeta as { main: Row; tails: Row[] }; p.stretchMeta = { main: { ...meta.main, ...over }, tails: meta.tails.map(t => ({ ...t, ...over })) }; };
  const PLANTS: Record<string, (p: Row) => void> = {
    'the row': p => { p.headway = 30; p.headwayByPeriod = every; p.headwayByHour = hourly; },
    'the stretch rows': stretch({ rows: { cadence: every, longestGap: every, consistent: PERIODS, hourly } }),
    'the stretch hours': stretch({ hourly }),
    'the stretch pooled': stretch({ pooled: every, period: every }),
    'the stretch edge': stretch({ edge }),
    mainStretchHourly: p => { p.mainStretchHourly = hourly; },
    directionReading: p => { p.directionReading = Object.fromEntries(PERIODS.map(k => [k, 30])); },
    pieceReadings: p => { const pieces = (p.pieceReadings as { pieces: Row[] }).pieces; p.pieceReadings = { pieces: pieces.map(x => ({ ...x, periods: Object.fromEntries(PERIODS.map(k => [k, { t: 'reading', v: 30 }])) })) }; },
    'a field nobody has listed': p => { p.someNewWaitByPeriod = every; },
  };
  it.each(Object.keys(PLANTS))('%s: cleared from the row', where => {
    for (const route of ['A400', 'T-20', 'CS8']) {
      const rows = rowsOf(route);
      rows.forEach(PLANTS[where]);
      if (where === 'the row') rows.forEach(r => { r.headway = null; });
      expect(card(structuredClone(rows)).waits, route).toEqual([]);
      const features = rows.map(properties => ({ properties }));
      clearOnDemandWaits(features);
      expect(JSON.stringify(features.map(f => { const { departuresByHour, departuresInDay, stretchMeta, ...rest } = f.properties; return [Object.keys(rest), stretchMeta]; }))).not.toMatch(/headway[A-Z]|hourly|cadence|pooled|edge|directionReading|someNew/i);
    }
  });
});

describe('a route its agency lists by hand (WVU PRT: a made-up timetable)', () => {
  const byHand = (route: string) => rowsOf(route).map(p => { delete p.bookingRequired; return p; });
  it.each(['A400', 'T-20', 'CS8'])('%s\'s rows, listed by hand, give no wait and no trips', route => {
    const { waits, trips } = card(byHand(route));
    expect(waits).toEqual([]);
    expect(trips).toBe(0);
  });
});

describe('what a booked route keeps', () => {
  it('its trips at a stop, without the waits saved beside them', () => {
    const p: Row = { ...rowsOf('A400')[0], stopPeriodEdges: { 1763: { midday: [540, 880, 12], ownEdge: { midday: { until: 880, every: 30 } } } }, stopLeavingValues: { A405: { trips: { midday: 12 }, edges: { midday: [540, 880, 12] }, all: 30, periods: { midday: 30 }, waits: { midday: 30 }, own: { midday: 30 } } }, nightsCounted: true };
    clearOnDemandWaits([{ properties: p }]);
    expect(p.stopPeriodEdges).toEqual({ 1763: { midday: [540, 880, 12] } });
    expect(p.stopLeavingValues).toEqual({ A405: { trips: { midday: 12 }, edges: { midday: [540, 880, 12] } } });
    expect(p.nightsCounted).toBe(true);
  });
  it('a line for each destination on its card, each without a wait (A400 names four)', () => {
    const midday = card(rowsOf('A400')).words.filter(w => w.startsWith('midday'));
    expect(midday).toHaveLength(4);
    for (const w of midday) expect(w).toMatch(/: (limited|irregular)$/);
  });
  it('bars that count the shared stretch\'s trips, where the waits were read (exo T-20: 2 at 9 AM and at 9 PM, when its branch has 1 and none)', () => {
    const [row] = rowsOf('T-20').filter(p => p.headsign === 'Beauharnois');
    clearOnDemandWaits([{ properties: row }]);
    expect([9, 21].map(h => directionHourTrips(Number(row.directionId), [row] as never, h))).toEqual([2, 2]);
  });
  it('the hour its one late trip leaves its own stop (exo T-20: 11:56 PM, not the shared stretch\'s 12:02 AM)', () => {
    const features = rowsOf('T-20').map(properties => ({ type: 'Feature', geometry: null, properties })) as unknown as GeoJSON.Feature[];
    normalizeRouteFilterFeatures(features as never);
    const route = buildCurrentRoute(`x::${features[0].properties!.routeId}`, { x: { type: 'FeatureCollection', features } }, 'Weekday', 'late')!;
    const model = buildRouteCardModel({ routeShortName: route.routeShortName ?? null, routeLongName: null, directions: route.directions, directionGroups: buildDirectionGroups(route, 'late'), agencyFeatures: features, period: 'late', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
    expect(model.groups.flatMap((g, i) => cardGroupLines(g, i, model.limitedWord)).map(l => `${l.label} ${l.value}`.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' '))).toEqual(['to Beauharnois 1 trip from 11 PM–12 AM']);
  });
  it('a chart where it had a wait in some hour, and none where it had none', () => {
    const [had] = rowsOf('A400'), none = rowsOf('A400').map(p => ({ onDemand: true, bookingRequired: true, departuresByHour: p.departuresByHour }) as Row)[0];
    clearOnDemandWaits([{ properties: had }, { properties: none }]);
    expect([had.hadHourWaits, none.hadHourWaits]).toEqual([true, undefined]);
  });
  it('nothing in a list, and no hours named, for a part of the day where its last trip only arrives (Drummondville A410: leaves 10:53 PM, arrives 11:06)', () => {
    const features = rowsOf('A410').map(properties => ({ properties }));
    normalizeRouteFilterFeatures(features);
    const rows = features.map(f => f.properties) as never;
    expect((features[0].properties.departuresByHour as Record<string, number>)[23]).toBe(1);
    expect(['evening', 'late'].map(period => [period, routeListDisplay(rows, period as never).noRegular ?? false, hasTripInPeriod(rows, period), hasDirectionPeriodService(features[0].properties as never, period as never)]))
      .toEqual([['evening', true, true, true], ['late', false, false, false]]);
    // The same trips at a stop where people can board count.
    expect(hasDirectionPeriodService({ ...features[0].properties, dropOffOnlyStops: [] } as never, 'late')).toBe(true);
  });
  it('nothing in a list from 2 to 6 AM, as an ordinary route with no wait', () => {
    const features = rowsOf('T-20').map(properties => ({ properties }));
    normalizeRouteFilterFeatures(features);
    expect(features.some(f => Object.values((f.properties.stopOwnDepartures ?? {}) as Record<string, Row>).some(stop => Number(stop.overnight) > 0))).toBe(true);
    expect(routeListDisplay(features.map(f => f.properties) as never, 'overnight')).toEqual({ headway: null, limited: false });
  });
  it('"Irregular" in a list where it has a trip, and nothing where the timetable is made up', () => {
    const listed = (rows: Row[]) => { const features = rows.map(properties => ({ properties })); normalizeRouteFilterFeatures(features); return routeListDisplay(rows as never, 'midday'); };
    expect(listed(rowsOf('A400'))).toMatchObject({ headway: null, noRegular: true });
    expect(listed(rowsOf('A400').map(p => { delete p.bookingRequired; return p; }))).toEqual({ headway: null, limited: false });
  });
});

describe('every other route', () => {
  it('an ordinary exo bus reads the same, field for field', () => {
    const rows = rowsOf('140').map(properties => ({ properties })), before = structuredClone(rows);
    clearOnDemandWaits(rows);
    expect(rows).toEqual(before);
    expect(card(rowsOf('140')).waits.length).toBeGreaterThan(0);
  });
  it('a stop point of an on-demand route is left alone, and clearing twice changes nothing', () => {
    const stop = { properties: { stopId: '1', onDemand: true, headway: 30 } as Row }, row = { properties: rowsOf('A400')[0] };
    clearOnDemandWaits([stop, row]);
    const once = structuredClone([stop, row]);
    clearOnDemandWaits([stop, row]);
    expect([stop, row]).toEqual(once);
    expect(stop.properties.headway).toBe(30);
  });
});
