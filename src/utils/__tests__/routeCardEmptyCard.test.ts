import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { shownRouteCard } from '../../../shared/routeCardHoverRows';
import { routeCardNotices, routeCardNoNumberWords } from '../../../shared/routeCardNotices';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import type { DayType, ShapeProperties } from '../../../shared/cardTypes';
import type { PeriodKey } from '../../../shared/config';
import ttc354json from './fixtures/ttc-354-weekday.json';
import ttc320json from './fixtures/ttc-320-11902-weekday.json';
import cornwall61json from './fixtures/cornwall-61-weekday.json';
import kingston4json from './fixtures/kingston-4-saturday.json';
import sault3json from './fixtures/sault-3-sunday.json';
import oneWayJson from './fixtures/one-direction-rows-7057.json';

// Release-my07zmos. Each card had no row in the part of the day while its list gave a figure (Atlas-Internal#2060, CIV-6855).
const plain = (s: string | undefined | null) => (s ?? '').replace(/[\u2060\u200b]/g, '').replace(/[\u00a0\u202f]/g, ' ');

function read(json: unknown, slug: string, routeId: string, day: DayType, period: PeriodKey, shortName?: string) {
  const fc = structuredClone(json) as GeoJSON.FeatureCollection;
  for (const f of fc.features) Object.assign(f.properties!, { agencySlug: slug }, shortName ? { routeShortName: shortName } : {});
  normalizeRouteFilterFeatures(fc.features as never);
  const route = buildCurrentRoute(`${slug}::${routeId}`, { [slug]: fc } as never, day, period)!;
  const model = shownRouteCard(route, {
    ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: fc.features as never,
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  } as never);
  const notices = routeCardNotices({
    directions: route.directions, model, period, maxHeadway: Infinity, nightView: false, agencyFeatures: fc.features as never,
    selectedRouteOutOfFilter: true, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '',
  } as never);
  const rows = model.groups.flatMap(g => g.rows).map(r => { const d = r.display(null); return `${plain(r.label)}: ${plain(d.limitedLabel ?? d.value.edgeText)}`; });
  const list = fc.features.map(f => f.properties as unknown as ShapeProperties).filter(p => String(p.routeId) === routeId);
  return { rows, model, notes: [notices.filter, notices.period].map(n => plain(n?.text)).join(' '), list: routeListDisplay(list, period) };
}

describe('a card with no row where the list gives a figure keeps the row the figure is read from', () => {
  it('TTC 354 weekday 6-9 AM: eastbound as the list says, no row westbound, whose last bus is before 6', () => {
    const { rows, list, model, notes } = read(ttc354json, 'ttc', '354', 'Weekday', 'amPeak');
    expect(rows).toEqual(['to Starspray: every 10 min until 6:26 AM']);
    expect(plain(list.edgeText)).toBe('every 10 min until 6:26 AM');
    expect(model.doesNotRun).toBe(false);
    // Without a number the row draws its name and no figure.
    expect(model.groups.flatMap(g => g.rows).map(r => r.display(null).value.headway)).toEqual([10]);
    expect(notes).not.toContain('no trips from 6–9 AM');
  });
  it("leaves the stop card's words for a route with no number at the stop as they were", () => {
    const rows = ttc354json.features.map(f => ({ ...f.properties, agencySlug: 'ttc' })) as unknown as ShapeProperties[];
    expect(plain(routeCardNoNumberWords(rows, 'amPeak'))).toBe('Runs only from 6–7 AM');
  });
  it('keeps the line saying when the route runs until every direction with buses has a row and the rows give its hours', () => {
    // TTC 320 weekday late: three northbound buses from 1:49 AM, none at the card's stop, have a row of their own (CIV-7057). This file has no
    // start hours, so the row names the whole part of the day (setOffRows-7057 reads the published ones).
    const late = read(ttc320json, 'ttc', '320', 'Weekday', 'late');
    expect(late.rows).toEqual(['to Queens Quay: every 5 min from 1:26 AM', '320A · to Steeles: 3 trips from 11 PM–2 AM']);
    // Every direction with buses has a row that gives its hours now, so the line goes.
    expect(late.notes).not.toContain('This route runs only');
    expect(read(ttc354json, 'ttc', '354', 'Weekday', 'amPeak').notes).not.toContain('This route runs only');
    // A bus that leaves outside its hours makes it untrue, so it goes.
    const early = structuredClone(ttc320json);
    for (const f of early.features) if (f.properties.directionId === 1) Object.assign(f.properties, { tripStartFirst: 24 * 60 + 5 });
    expect(read(early, 'ttc', '320', 'Weekday', 'late').notes).not.toContain('This route runs only');
  });
  it('names both places where the buses go to two (Cornwall 61 weekday midday)', () => {
    const routeId = String(cornwall61json.features.find(f => (f.properties as { stretchPeriodEdge?: Record<string, unknown> }).stretchPeriodEdge?.midday)!.properties.routeId);
    expect(read(cornwall61json, 'cornwall', routeId, 'Weekday', 'midday').rows).toEqual(['to 540 Adolphus / Cornwall Community Hospital: every 56 min until 10:59 AM']);
  });
  it('gives each loop its own trips, and the list no figure, where the figure is true of neither (Sault Ste. Marie 3 Sunday 6-9 AM)', () => {
    const { rows, list } = read(sault3json, 'sault-ste-marie', '3', 'Sunday', 'amPeak');
    expect(rows).toEqual(['to Westside 1 CW: 2 trips from 7–9 AM', 'to Westside 2 CCW: 1 trip from 7–9 AM']);
    // CIV-6520: the same rows give no count where more buses go to the same place on another path.
    const split = structuredClone(sault3json) as unknown as { features: Array<{ properties: ShapeProperties }> };
    for (const { properties: p } of split.features) Object.assign(p, { splitPathStop: 'shared', stopOwnDepartures: { ...p.stopOwnDepartures, shared: { amPeak: 9 } } });
    expect(read(split, 'sault-ste-marie', '3', 'Sunday', 'amPeak').rows).toEqual(['to Westside 1 CW: Irregular', 'to Westside 2 CCW: Irregular']);
    expect(list).toMatchObject({ headway: null, noRegular: true });
    // Only on that day: its weekday list keeps its number.
    const weekday = structuredClone(sault3json);
    for (const f of weekday.features) f.properties.day = 'Weekday';
    expect(read(weekday, 'sault-ste-marie', '3', 'Weekday', 'amPeak').list.headway).not.toBeNull();
  });
  it('adds no row where the list itself gives no figure (Kingston 4 Saturday 6-9 AM: one way has too few buses)', () => {
    const { rows, list } = read(kingston4json, 'kingston', '4', 'Saturday', 'amPeak');
    expect(list).toMatchObject({ headway: null });
    expect(rows).toEqual([]);
  });
  it('adds no row where the figure is known to be untrue (UNTRUE_FIGURE_CARDS)', () => {
    expect(read(ttc354json, 'smat', '354', 'Weekday', 'amPeak', '30').rows).toEqual([]);
  });
});

// CIV-7057, release-my0wteco: #1857's 60 minutes are read from the spacing between buses, never the wait to the end of the part of the day (CIV-4372).
describe('a direction with no row beside one that has a row gives its own frequency', () => {
  const rowsOf = (slug: string, short: string, day: DayType, period: PeriodKey, edit?: (p: Record<string, unknown>) => void) => {
    const features = structuredClone(oneWayJson.features).filter(f => f.properties.agencySlug === slug);
    for (const f of features) edit?.(f.properties as Record<string, unknown>);
    return read({ type: 'FeatureCollection', features }, slug, String(features[0].properties.routeId), day, period, short).rows;
  };
  it.each([
    ['cttransit', '906', 'Weekday', 'pmPeak', 'to Cromwell Express: every 60 min until 5:43 PM'],
    ['riverside', '15', 'Sunday', 'amPeak', 'to Riverside Vine St Hub: every 44 min from 7:08 AM'],
    ['tahoe-transportation', '51', 'Saturday', 'late', 'to Kingsbury: every 30 min until 12:02 AM'],
  ] as const)('%s %s %s %s', (slug, short, day, period, row) => {
    expect(rowsOf(slug, short, day, period)).toContain(row);
  });
  // Strategy, December 25: named until CIV-7477, as two branches share the row and the first bus leaves before 4:26 PM.
  it('NJ Transit 133 southbound, weekday 3-7 PM, keeps "Irregular"', () => {
    expect(rowsOf('njt', '133', 'Weekday', 'pmPeak').join()).not.toContain('from 4:26 PM');
  });
  it('gives no row where the buses come less often than every 60 min', () => {
    const slower = (p: Record<string, unknown>) => {
      const edges = [p.stretchPeriodEdge, (p.stretchMeta as { main?: { edge?: unknown } } | undefined)?.main?.edge] as Array<Record<string, { every: number }> | undefined>;
      for (const e of edges) if (e?.pmPeak) e.pmPeak.every = 61;
    };
    expect(rowsOf('cttransit', '906', 'Weekday', 'pmPeak', slower).join()).not.toContain('Cromwell');
  });
});
