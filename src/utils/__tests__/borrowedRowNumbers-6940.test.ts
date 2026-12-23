import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { cardGroupLines } from '../../../shared/routeCardRowHelpers';
import { shownRouteCard, withHoveredParts } from '../../../shared/routeCardHoverRows';
import { readCardAtMapStop } from '../../../shared/routeCardMapStop';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { cardRowReadings } from '../../../shared/routeListRange';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import type { PeriodKey } from '../../../shared/config';

// CIV-6940 (#2154): no destination row shows a number none of its own buses run. Real rows of the Dec 22 data, one direction each.
const routes = JSON.parse(readFileSync(join(__dirname, 'fixtures/borrowed-rows-civ6940.json'), 'utf8')) as Record<string, ShapeProperties[]>;

function card(name: string, period: PeriodKey) {
  const { input } = inputFor(name, period);
  const model = buildRouteCardModel(input);
  return model.groups.flatMap((g, i) => cardGroupLines(g, i, 'Irregular', false).map(l => `${l.label}: ${l.value.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')}`));
}

function inputFor(name: string, period: PeriodKey) {
  const features = routes[name].map(p => ({ type: 'Feature', geometry: null, properties: { ...p } })) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features as never);
  const directions = routeCardDirectionOrder(features.map(f => readCardAtMapStop(f.properties as unknown as ShapeProperties)), period);
  const route = { routeShortName: name.split('-').pop()!, routeLongName: null, directions };
  return { route, input: { ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false } };
}

describe('a route card row whose number is other buses\' (CIV-6940)', () => {
  it.each([
    // Another row in the direction has buses then: the row comes off.
    ['lacmta-720', 'evening', ['to 5th / Colorado: every 15 min']],
    ['ttc-501', 'midday', ['Shared stretch of 501 and 501B: every 6–8 min', '501 · to Humber: every 10 min', '501B · to York: every 10 min', '501 · to York: every 10 min']],
    ['ttc-85', 'amPeak', ['Shared stretch of 85A and 85C: every 10 min', '85A · to Rouge Hill GO: every 20 min from 6:42 AM', '85C · to Toronto Zoo via Meadowvale: every 20 min']],
    // The only row: it names where the buses it counts go on to, never where others end before its stop (CTA 82 to Homan & Jackson).
    ['nyct-bus-bronx-BX19', 'late', ['to Hamilton Heights Bway-145 St: every 12 min until 12:10 AM, then every 45 min']],
    ['cta-82', 'late', ['to Devon & Kedzie Terminal: every 23 min until 12:42 AM']],
    // It names where the buses at the stop go: 4 to Harlem and 2 to Forest Preserve there, though 4 leave for each elsewhere.
    ['cta-80', 'late', ['to Irving Park & Harlem: every 18 min until 1:15 AM']],
    // Bachman's trains are counted at other stops only; Fair Park's are the four at Victory (11:05, 11:50, 12:35, 1:35).
    ['dart-ORANGE', 'late', ['to Fair Park: every 45 min']],
    // Fewer than 3 buses to each place: both, most first. Two signs for one last stop are one place.
    ['pace-290', 'late', ['to Touhy Ave & Central Ave / Park Ridge Metra (Prospect Ave & Summit Ave): every 52 min']],
    ['pvta-R14', 'amPeak', ['to Pheasant Hill: every 72 min']],
    // Its own buses leave this stop, one by one: the wait is theirs, not the stretch's (timetable: 5 to 30 min apart, no 40 min gap).
    ['cttransit-206', 'amPeak', ['to Lighthouse Rd: every 26 min']],
    // One of its own buses is still out, but four others run under a sign with no row: named for those, never "1 trip".
    ['norta-103', 'amPeak', ['to Cutoff Rec. Ctr. via N.O. Military Academy: every 40 min']],
    // One of its own buses is still out and another row has the rest: it reads its trips.
    ['nyct-subway-A', 'evening', ['Shared stretch: every 8 min', 'to Inwood-207 St: every 18 min', 'to Euclid Av: 1 trip from 7–11 PM']],
    // The number is only in the row's words ("every 14 min until 5:49 PM", "every 21 min until 12:11 AM"): it counts as one.
    ['cta-28', 'pmPeak', ['to Lake Park & 47th Street Terminal: every 14 min', 'to Union Station Transit Center: every 14 min from 4:32 PM']],
    ['cta-35', 'late', ['to 36th Street & Kedzie Terminal: every 21 min until 12:11 AM']],
    // Buses that start partway keep their own row, under the place they go to.
    ['sfmta-1', 'midday', ['Shared stretch: every 4–5 min', 'to Drumm + Clay: every 9 min', 'from Sacramento St & Presidio Ave: every 9 min']],
    // Its own buses leave its stops then, though none leaves the first one: the row stays.
    ['ttc-506', 'late', ['to High Park: every 10 min until 1:39 AM']],
  ] as const)('%s %s', (name, period, lines) => {
    expect(card(name, period)).toEqual(lines);
  });

  // The public map's own number is what turns this row's list reading to "Irregular", so it is read as the public site does.
  // NCTD 371's one row comes to say its trips, so its card shows no number at all (timetable: 3:28, 5:16 and 6:55 PM).
  it.each([
    ['gcrta-19', 'amPeak', { sharedHeadway: 30, headway: 62 }],
    ['nctd-371', 'pmPeak', { headway: 108 }],
  ] as const)('a direction whose rows change keeps its list number where buses come evenly (%s)', async (name, period, list) => {
    vi.resetModules();
    vi.stubEnv('VITE_ATLAS_MODE', 'public');
    const { normalizeRouteFilterFeatures: normalize } = await import('../../../shared/routeFilterNormalize');
    const { routeListDisplay } = await import('../../../shared/routeListDisplay');
    const features = routes[name].map(p => ({ type: 'Feature', geometry: null, properties: { ...p } }));
    normalize(features as never);
    const display = routeListDisplay(features.map(f => f.properties), period);
    expect(display).toMatchObject(list);
    expect(display.noRegular).toBeUndefined();
    vi.unstubAllEnvs();
  });

  it('a renamed row keeps its own reading while an hour is hovered, never the trips of the row it was (CTA 82)', () => {
    const { route, input } = inputFor('cta-82', 'late');
    const [row] = withHoveredParts(route, input, shownRouteCard(route, input)).groups.flatMap(g => g.rows);
    expect(row.borrowedFeature).toBe(true);
    expect(row.display(23)).toEqual(row.display(null));
    expect(row.display(23).value.edgeText).toMatch(/^every 23 min until/);
    // No bus goes there at midday, so it says so; it does go there from 6 to 9 AM.
    expect(row.display(12).limitedLabel?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toMatch(/^No trips from 9 AM/);
    expect(row.display(8).limitedLabel?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toMatch(/^\d+ trips from 6/);
  });

  it('what the map draws and hides reads every row as before', () => {
    const rows = routes['lacmta-720'].map(p => ({ ...p }));
    expect(cardRowReadings(rows, 'evening', true).map(r => r.feature.headsign)).toContain('Sepulveda / Federal Building Roadway');
    expect(cardRowReadings(rows, 'evening').map(r => r.feature.headsign)).toEqual(['5th / Colorado']);
  });
});
