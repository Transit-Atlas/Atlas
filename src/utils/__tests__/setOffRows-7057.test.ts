import { describe, expect, it } from 'vitest';
import type { TimePeriod } from '../../../shared/cardTypes';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { cardIrregularFeatures } from '../../../shared/frequencySegmentFilters';
import { shownRouteCard, withHoveredParts } from '../../../shared/routeCardHoverRows';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { cardGroupLines, rowIsDrawn } from '../../../shared/routeCardRowHelpers';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { NO_BUS_ROWS, setOffRowsOf, withSetOffValue, WRONG_COUNT_ROWS } from '../../../shared/routeCardSetOffRows';
import data from '../../../shared/__tests__/fixtures/set-off-rows-7057.json';

/** A route's card, from the published route file (December 24, 2026). */
function card(key: keyof typeof data, period: TimePeriod) {
  const [slug, routeId, day] = key.split('|');
  const layer = structuredClone(data[key]) as never as GeoJSON.FeatureCollection;
  normalizeRouteFilterFeatures(layer.features as never);
  const route = buildCurrentRoute(`${slug}::${routeId}`, { [slug]: layer } as never, day as never, period)!;
  const input = {
    ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: layer.features, period,
    maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  } as never;
  return withHoveredParts(route as never, input, shownRouteCard(route as never, input));
}

/** One direction's lines on it. */
function lines(key: keyof typeof data, period: TimePeriod, dirId: number) {
  const model = card(key, period);
  return model.groups.flatMap((g, i) => (Number(g.dirId) === dirId ? cardGroupLines(g, i, model.limitedWord) : []))
    .map(l => `${l.label}: ${l.value}`.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, ''));
}

// CIV-7057: a direction runs when a bus sets off in it, though none passes the stop the card counts at.
describe('a direction whose buses miss the card’s stop has its row (CIV-7057)', () => {
  it('YRT 5 westbound weekday 6-9 AM is named for its buses’ own last stop, short of the full line', () => {
    expect(lines('yrt|5|Weekday', 'amPeak', 1)).toEqual(['to Glen Shields Av / Dufferin St: every 22 min']);
  });

  it('YRT 5 westbound midday, where the full line runs, keeps its name', () => {
    expect(lines('yrt|5|Weekday', 'midday', 1).join()).toContain('to Glen Shields Avenue: every 32 min');
  });

  it('MBTA 9 to City Point weekday 6-9 AM gives its wait', () => {
    expect(lines('mbta|9|Weekday', 'amPeak', 0)).toEqual(['to City Point: every 7–14 min']);
  });

  it('TTC 320 northbound weekday late gives its 3 trips and their hours, not a wait for the whole period', () => {
    const [line, ...rest] = lines('ttc|320|Weekday', 'late', 1);
    expect(rest).toEqual([]);
    expect(line).toContain('to Steeles: 3 trips from 1–2 AM');
  });

  // Strategy, 2026-12-24 and 26: a row none of whose own buses leave in the hovered hour's part of the day says so, never Irregular.
  it.each([
    ['ttc|320|Weekday', 'late', 12, ['No trips from 9 AM–3 PM', 'No trips from 9 AM–3 PM']], // no bus either way
    ['cats|3|Sunday', 'evening', 10, ['No trips from 9 AM–3 PM']], // to 36th Street Station, while buses go to Outbound
    ['cats|3|Sunday', 'evening', 18, ['3 trips from 5–7 PM']], // some of its own
  ] as const)('%s %s card, hovering hour %i', (key, period, hour, expected) => {
    const groups = card(key, period).groups.filter(g => !key.startsWith('cats') || Number(g.dirId) === 1);
    expect(groups.flatMap(g => g.rows.map(row => row.display(hour).limitedLabel?.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '')))).toEqual(expected);
  });

  // Strategy, 2026-12-27: never "No trips" while buses with the row's own sign run that way, even ones that end short of its last stop.
  it.each([
    ['yrt|5|Weekday', 'midday', 7, 'to Glen Shields Avenue'], // 8 buses, to Dufferin St
    ['yrt|5|Weekday', 'pmPeak', 7, 'to Glen Shields Avenue'],
    ['cats|3|Sunday', 'midday', 19, 'to Outbound'], // to 36th Street Station
  ] as const)('%s %s card, hovering hour %i: %s has buses with its sign', (key, period, hour, label) => {
    const row = card(key, period).groups.filter(g => Number(g.dirId) === 1).flatMap(g => g.rows).find(r => r.label === label);
    expect(row?.display(hour).limitedLabel).toBe('Irregular');
  });

  // Strategy, 2026-12-26 (CIV-7275): a hovered hour says the same whichever part of the day is open.
  it.each(['santa-cruz-metro|2|Sunday', 'cats|3|Sunday', 'metrohouston|236|Weekday'] as const)('%s: every hour reads the same on each part’s card', key => {
    const said = new Map<string, Set<string>>();
    for (const period of ['amPeak', 'midday', 'pmPeak', 'evening', 'late'] as const) {
      for (const g of card(key, period).groups) for (const row of g.rows) for (let hour = 6; hour < 26; hour++) {
        const { value, limitedLabel } = row.display(hour), line = `${g.dirId} ${row.label} ${hour}`;
        said.set(line, (said.get(line) ?? new Set()).add(String(limitedLabel ?? value.headwayLabel ?? value.edgeText ?? value.headway)));
      }
    }
    expect([...said].filter(([, words]) => words.size > 1).map(([line, words]) => `${line}: ${[...words].join(' / ')}`)).toEqual([]);
  });

  // Strategy, 2026-12-27: a trip belongs to the part of the day when people can first board it (this one leaves its staging area at 5:55, first boarding 6:03).
  it('HART 36 weekday counts its first bus from 6 AM, not before', () => {
    const row = card('hart|36|Weekday', 'midday').groups.find(g => Number(g.dirId) === 0)!.rows[0];
    const said = (hour: number) => String(row.display(hour).limitedLabel).replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
    expect([said(5), said(7)]).toEqual(['No trips from 2–6 AM', '3 trips from 6–9 AM']);
  });

  it('Houston 204 weekday never says "No trips" from Jefferson St at midday, where a bus starts at 2:50 PM', () => {
    const said = (['amPeak', 'pmPeak', 'evening'] as const).flatMap(period => card('metrohouston|204|Weekday', period).groups.flatMap(g => g.rows))
      .filter(row => row.label.startsWith('from Jefferson St')).map(row => row.display(12).limitedLabel?.replace(/[\u00a0\u202f]/g, ' '));
    expect([...new Set(said)]).toEqual(['Irregular']);
  });

  it('Beeline 45 Saturday 6-9 AM counts the bus that runs alone on its pattern too', () => {
    expect(lines('beeline|45|Saturday', 'amPeak', 1).join()).toContain('2 trips from 6–9 AM');
  });

  it('Dayton 17 weekday evening counts the buses that start further along', () => {
    expect(lines('dayton|17|Weekday', 'evening', 0).join()).toContain('3 trips');
  });

  it('TransLink N19 weekday late says 1 trip, never Irregular', () => {
    expect(lines('translink|6834|Weekday', 'late', 0).join()).toMatch(/to Surrey Central: 1 trip from /);
  });
});

// CIV-7057 (Strategy, December 25): rows named until CIV-7174 counts each trip at its first stop.
describe('a row whose published count is wrong gives none (CIV-7057)', () => {
  const direction = (agencySlug: string, routeShortName: string | null, day: string, directionId: number, headsign: string, period: string) => ({
    agencySlug, routeShortName, day, directionId, headsign, stopOrder: ['a', 'b'], stopOwnDepartures: { a: { [period]: 2 } }, tripStarts: {},
  }) as never;
  const words = (rows: ReturnType<typeof setOffRowsOf>, period: TimePeriod) => rows.map(row =>
    withSetOffValue({ id: 'r', display: () => ({ value: {} }) } as never, row, period, 'Irregular').display(null).limitedLabel?.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, ''));

  it('a named row says "Irregular", and one with no route number is found too', () => {
    expect(words(setOffRowsOf(0, [direction('gcrta', '26-26A', 'Weekday', 0, 'Downtown', 'overnight')], [], 'overnight'), 'overnight')).toEqual(['Irregular']);
    expect(words(setOffRowsOf(1, [direction('summit-stage', null, 'Sunday', 1, 'Breckenridge', 'amPeak')], [], 'amPeak'), 'amPeak')).toEqual(['Irregular']);
  });
  it('only the named destination of a direction is held (RTC 103)', () => {
    const rows = setOffRowsOf(1, [direction('rtcsnv', '103', 'Sunday', 1, 'Decatur & Blue Diamond', 'overnight'), direction('rtcsnv', '103', 'Sunday', 1, 'RTC Mobility Training Ctr at SMF', 'overnight')], [], 'overnight');
    expect(words(rows, 'overnight')).toEqual(['Irregular', '2 trips from 2–6 AM']);
  });
  it('a direction no bus sets off in gets no row (NJ Transit 163S to New York)', () => {
    expect(setOffRowsOf(0, [direction('njt', '163S', 'Weekday', 0, 'New York via Union City', 'late')], [], 'late')).toEqual([]);
  });
  it('the two lists name no row twice', () => {
    expect([...NO_BUS_ROWS].filter(row => WRONG_COUNT_ROWS.has(row))).toEqual([]);
  });
});

// Strategy, December 25: a wait that names a start later than the first bus isn't said. RT302 leaves at 3:20, 4:45, 5:30 and 6:20 PM.
describe('a direction whose wait would start late keeps "Irregular" (CIV-7057, until CIV-7477)', () => {
  it('MWRTA RT302 to Southborough, weekday 3-7 PM', () => {
    const said = lines('mwrta|f9f1a217-833b-42ef-affc-edc28e302365|Weekday', 'pmPeak', 0);
    expect(said.join()).toContain('Irregular');
    expect(said.join()).not.toMatch(/every|from/);
  });

  it('NJ Transit 133 southbound, weekday 3-7 PM', () => {
    const said = lines('njt|33|Weekday', 'pmPeak', 1);
    expect(said.join()).toContain('Irregular');
    expect(said.join()).not.toMatch(/every|from/);
  });
});

// The critic's three (December 25): each names what the card or the map read before the fix.
describe('the added rows stay true to the timetable and off the map (CIV-7057)', () => {
  it('Santa Cruz 2N, Sunday 6-9 AM, has no row to Watsonville: the 3 buses are the 2’s', () => {
    expect(lines('santa-cruz-metro|2N|Sunday', 'amPeak', 0).join()).not.toMatch(/Watsonville.*trips/);
    expect(lines('santa-cruz-metro|2|Sunday', 'amPeak', 0).join()).toMatch(/Watsonville.*3 trips from 8–9 AM/);
  });

  it('Brampton 502, Sunday 6-9 AM, names no destination, and each heading still has its line', () => {
    const model = card('brampton|502|Sunday', 'amPeak');
    expect(model.groups.map(g => g.rows.filter(row => rowIsDrawn(row, g, model.unnamedRows)).length)).toEqual([1, 1]);
  });

  it('CATS 3, Sunday 6-9 AM, still says where its other direction goes', () => {
    expect(lines('cats|3|Sunday', 'amPeak', 0)).toEqual(['to Inbound: every 40 min from 7:12 AM']);
    expect(lines('cats|3|Sunday', 'amPeak', 1)).toHaveLength(1);
  });

  it('Houston 204 to Downtown, weekday 3-7 PM, gives no wait for the whole of it: its last bus leaves at 5:57', () => {
    expect(lines('metrohouston|204|Weekday', 'pmPeak', 1).join()).not.toMatch(/to Downtown: every 15 min$/);
  });

  it.each(['metrohouston|236|Weekday', 'ttc|320|Weekday', 'mwrta|f9f1a217-833b-42ef-affc-edc28e302365|Weekday'] as const)('%s: the hide setting reads the card without them', key => {
    const [slug] = key.split('|');
    const named = (withStarts: boolean) => {
      const layer = structuredClone(data[key]) as never as GeoJSON.FeatureCollection & { runningTimes?: unknown; runningTimePatterns?: unknown };
      normalizeRouteFilterFeatures(layer.features as never);
      // The hide setting reads lines the map draws; the saved lines carry no shape.
      for (const f of layer.features) f.geometry = { type: 'LineString', coordinates: [[0, 0], [0, 1]] };
      if (!withStarts) for (const f of layer.features) f.properties = { ...f.properties, stopOwnDepartures: undefined, stopLoneDepartures: undefined };
      return (['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'] as const).flatMap(period =>
        [...cardIrregularFeatures({ [slug]: layer }, period).keys()].map(p => `${period} ${p.directionId} ${p.headsign}`));
    };
    expect(named(true).filter(line => !named(false).includes(line))).toEqual([]);
  });
});
