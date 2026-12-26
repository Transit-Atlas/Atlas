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
    // TTC 320 weekday late: three northbound buses from 1:49 AM, and no figure to give them a row.
    const late = read(ttc320json, 'ttc', '320', 'Weekday', 'late');
    expect(late.rows).toEqual(['to Queens Quay: every 5 min from 1:26 AM']);
    expect(late.notes).toContain('This route runs only from 1–2 AM.');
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
