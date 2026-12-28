import { describe, expect, it } from 'vitest';
import type { TimePeriod } from '../../../shared/cardTypes';
import type { CardRow } from '../../../shared/routeCardRowTypes';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { shownRouteCard, withHoveredParts } from '../../../shared/routeCardHoverRows';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import data from '../../../shared/__tests__/fixtures/hovered-hours-6952.json';

/** Each saved route's rows on its five cards, built once: a card on a long shared stretch reads every stop there (NJ Transit 167, 5 s when built twice). */
const cardsOf = new Map<keyof typeof data, { period: TimePeriod; rows: CardRow[] }[]>();
function cards(key: keyof typeof data) {
  const built = cardsOf.get(key);
  if (built) return built;
  const [slug, routeId, day] = key.split('|');
  const read: { period: TimePeriod; rows: CardRow[] }[] = [];
  for (const period of ['amPeak', 'midday', 'pmPeak', 'evening', 'late'] as TimePeriod[]) {
    const layer = structuredClone(data[key]) as never as GeoJSON.FeatureCollection;
    normalizeRouteFilterFeatures(layer.features as never);
    const route = buildCurrentRoute(`${slug}::${routeId}`, { [slug]: layer } as never, day as never, period);
    if (!route) continue;
    const input = {
      ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: layer.features, period,
      maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    } as never;
    read.push({ period, rows: withHoveredParts(route as never, input, shownRouteCard(route as never, input)).groups.flatMap(g => g.rows) });
  }
  cardsOf.set(key, read);
  return read;
}

/** What a destination's row says at an hour, from each part of the day's card, from the published route file (December 26, 2026). */
function saidAt(key: keyof typeof data, label: string, hour: number, short?: string): Record<string, string> {
  const said: Record<string, string> = {};
  for (const { period, rows } of cards(key)) {
    const row = rows.find(r => r.label === label && (!short || r.feature.routeShortName === short));
    if (!row) continue;
    const { value, limitedLabel } = row.display(hour);
    const words = limitedLabel ?? value.headwayLabel ?? value.edgeText ?? (value.headway == null ? 'blank' : `every ${value.headway}`);
    said[period] = words.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
  }
  return said;
}

// CIV-6952: a line with no figure for an hour reads it from the card for that hour's own part of the day (Strategy, 2026-12-27).
describe('an hour a row has no figure for says the same on every card (CIV-6952)', () => {
  it('Mountain Metro 37 to Airport, Sunday 8 PM: no bus runs then', () => {
    const said = saidAt('mountainmetro|3613|Sunday', 'to Airport', 20);
    expect(Object.keys(said)).toEqual(['amPeak', 'midday', 'pmPeak']);
    expect(new Set(Object.values(said))).toEqual(new Set(['No trips from 7–11 PM']));
  });

  it('Brantford 20 to Blackburn Dr, weekday 12 AM: never blank', () => {
    const said = saidAt('brantford|3076|Weekday', 'to Blackburn Dr via Downtown', 24);
    expect(Object.keys(said)).toHaveLength(5);
    expect(new Set(Object.values(said)).size).toBe(1);
    expect(Object.values(said)).not.toContain('blank');
  });

  it('MBTA 455 to Salem Depot, weekday 12 AM: the late card’s wait, not the open part’s', () => {
    const said = saidAt('mbta|455|Weekday', 'to Salem Depot via Central Square', 24);
    expect(Object.keys(said)).toHaveLength(5);
    expect(new Set(Object.values(said))).toEqual(new Set(['every 40 min until 12:56 AM']));
  });

  it('CTA 55A to Midway, weekday noon: never the wait of the 55N beside it, which has the same destination', () => {
    expect(new Set(Object.values(saidAt('cta|55N|Weekday', 'to Midway Orange Line Station', 12, '55A')))).toEqual(new Set(['1 trip from 9–10 AM']));
    expect(new Set(Object.values(saidAt('cta|55N|Weekday', 'to Midway Orange Line Station', 12, '55N')))).toEqual(new Set(['every 23']));
  });

  // Strategy, 2026-12-27: a row that names only a place counts every bus on the card that goes there; one that names its route counts only that route's.
  it('AC Transit to Jack London Square, Saturday 9 PM: the 72 goes there, so the 72L’s row gives its wait', () => {
    expect(saidAt('actransit|72L|Saturday', 'to Jack London Square', 21, '72L').evening).toBe('every 31');
  });

  it('SamTrans to Redwood City, Saturday 2 PM: the late card’s row gives the 296’s wait, and the row named 296O does not', () => {
    expect(saidAt('samtrans|296O|Saturday', 'to Redwood City Transit Center', 14).late).toBe('every 15');
    expect(saidAt('samtrans|296O|Saturday', '296O · to Redwood City Transit Center', 14)).toEqual({ evening: 'Irregular' });
  });

  it('NYC 6 to Brooklyn Bridge, weekday: the 9 AM to 3 PM card, which has the 6X’s row too, reads the one row each other card has', () => {
    const at = (hour: number) => new Set(['6', '6X'].flatMap(short => Object.values(saidAt('nyct-subway|6|Weekday', 'to Brooklyn Bridge-City Hall', hour, short))));
    expect(at(7)).toEqual(new Set(['every 7']));
    expect(at(18)).toEqual(new Set(['every 8']));
  });

  it('TTC 12D to U of T Scarborough, weekday: its first bus leaves at 6:47 AM, so its AM card names that at 6 AM and reads 8 AM as every other card does', () => {
    const at = (hour: number) => saidAt('ttc|12|Weekday', '12D · to U of T Scarborough', hour);
    expect(Object.keys(at(8))).toEqual(expect.arrayContaining(['amPeak', 'midday', 'pmPeak']));
    expect(new Set(Object.values(at(8)))).toEqual(new Set(['every 24']));
    expect(at(6).amPeak).toBe('every 24 min from 6:47 AM');
  });

  it('SEPTA 40 to Conshohocken-Monument, weekday 6 AM: the start time comes from the row’s own trips, not its stretch, and its AM card keeps it', () => {
    expect(saidAt('septa|40|Weekday', 'to Conshohocken-Monument', 6).amPeak).toBe('every 21 min from 6:38 AM');
  });

  it('Sonoma County to South, weekday 7 AM: two rows of the AM card cover the hour, so the midday card’s row keeps to its own route', () => {
    expect(saidAt('sonoma-county|6951|Weekday', 'to South', 7).midday).toBe('every 38 min from 7:32 AM');
  });

  it('NJ Transit 34 to Bloomfield, weekday 6 AM: no bus leaves from 5:39 to 6:42 AM, so its AM card keeps the start time', () => {
    expect(saidAt('njt|101|Weekday', '34B · to Bloomfield', 6).amPeak).toBe('every 17 min from 6:42 AM');
  });

  it('NYC 6 to Brooklyn Bridge, weekday 9 AM: of the midday card’s two rows, the 6X’s runs then and the 6’s starts at 12:19 PM', () => {
    const { midday, ...others } = saidAt('nyct-subway|6|Weekday', 'to Brooklyn Bridge-City Hall', 9, '6');
    expect(new Set(Object.values(others))).toEqual(new Set(['every 9']));
    expect(midday).toBe('every 8 min from 12:19 PM');
  });

  it('SamTrans to Redwood City, Saturday 8 PM: of the evening card’s two rows, the 296 gives a wait and the 296O is Irregular', () => {
    expect(saidAt('samtrans|296O|Saturday', 'to Redwood City Transit Center', 20, '296O').late).toBe('every 45');
  });

  it('Winnipeg 444 to Kildonan Place Hub, weekday 8 AM: its AM card keeps every 36, not the every 18 another card has', () => {
    expect(saidAt('winnipeg|444|Weekday', 'to Kildonan Place Hub', 8).amPeak).toBe('every 36');
  });

  // Strategy, 2026-12-27: where 1 to 3 trips leave out a bus the row's stop has, the saved hours decide what the hour says.
  const everyCard = (key: keyof typeof data, label: string, hour: number) => [...new Set(Object.values(saidAt(key, label, hour)))];

  it('AC Transit 72M, weekday 5 AM: the hours add up to the stop’s count, so it says the 5:37 bus, not "1 trip from 2–3 AM"', () => {
    expect(everyCard('actransit|72M|Weekday', '72M · to Jack London Square', 5)).toEqual(['1 trip from 5–6 AM']);
  });

  it('OC Transpo 85 to Bayshore, weekday 2 AM: every trip its stop has that night, though none leaves before 5 AM', () => {
    expect(everyCard('octranspo|85|Weekday', 'to Bayshore', 26)).toEqual(['2 trips from 5–6 AM']);
  });

  it('Pittsburgh 71B, weekday 3 and 4 AM: its stop has 3 buses and the saved hours, which start at 5 AM, hold 2, so the third could leave in either', () => {
    for (const hour of [27, 28]) expect(everyCard('port-authority-pa|71B|Weekday', '71B · to Inbound-Downtown', hour)).toEqual(['Irregular']);
    expect(everyCard('port-authority-pa|71B|Weekday', '71B · to Inbound-Downtown', 5)).toEqual(['every 30']);
  });

  it('Victoria 3 to Royal Jubilee, Saturday 6 AM: none of the saved hours has a bus then, so the words stay', () => {
    expect(everyCard('victoria|3-VIC|Saturday', 'to Royal Jubilee', 6)).toEqual(['1 trip from 8–9 AM']);
  });

  it('Champaign 5 to Round Barn Road, weekday 4 PM: its AM card finds the row, though the route has another ID by then', () => {
    expect(saidAt('mtd-champaign|GREENHOPPER|Weekday', 'to Round Barn Road - Holiday Park', 16)).toMatchObject({ amPeak: 'every 30', pmPeak: 'every 30' });
  });

  it('NJ Transit 167Q to New Milford, Saturday 4 PM: its AM card finds the row other cards call 167', () => {
    const later = saidAt('njt|60|Saturday', '167 · to New Milford', 16), am = saidAt('njt|60|Saturday', '167Q · to New Milford', 16);
    expect(later.pmPeak).toMatch(/^every \d+$/);
    expect(am).toEqual({ amPeak: later.pmPeak });
  });
});
