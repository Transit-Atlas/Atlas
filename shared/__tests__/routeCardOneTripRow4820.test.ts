import { partWeekListIrregular } from '../partWeekRows';
import { describe, expect, it } from 'vitest';
import { buildRouteFacts } from '../routeFacts';
import { buildCurrentRoute } from '../routeCardRoute';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardRows';
import { routeCardNoNumberWords, routeCardNotices } from '../routeCardNotices';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { stopRunsOnlyText } from '../noticeCopy';

// CIV-4820: Calgary 699 weekday, AM peak. Toward School Service one 7:36 AM trip (a route that runs on fewer than 3 weekdays),
// and the other direction's trips run at midday. The one-trip row has trips by hour but no figure; the card read "This route
// has no trips from 6–9 AM" beside it. Real values from the calgary build (route 699-20800), trimmed to what the card reads.
const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
const row = (directionId: number, partial: Record<string, boolean>, departuresByHour: Record<string, number>, extra: Record<string, unknown> = {}) => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
  properties: {
    routeId: '699-20800', directionId, tier: 'span', serviceClass: 'irregular', headwayByPeriod: { ...none }, periodCoverageHeadway: { ...none },
    partialWeekdayServiceByPeriod: { amPeak: false, midday: false, pmPeak: false, evening: false, late: false, overnight: false, ...partial },
    departuresByHour, departuresInDay: Object.values(departuresByHour).reduce((a, b) => a + b, 0), routeShortName: '699', day: 'Weekday', headsign: 'SCHOOL SERVICE',
    routeNoFigureReason: 'partialWeekday', worstDirectionPeriodCoverageHeadway: { ...none }, ...extra,
  },
}) as unknown as GeoJSON.Feature;

const oneTrip = row(1, { amPeak: true }, { 7: 1 }, { stretchRole: 'variant', noOwnServiceByPeriod: ['amPeak'] });
const middayOnly = row(0, { midday: true }, {});

const cardFor = (features: GeoJSON.Feature[], selectedRouteOutOfFilter = true, period: 'amPeak' | 'overnight' = 'amPeak') => {
  normalizeRouteFilterFeatures(features as never);
  const key = buildRouteFacts({ ...features[0].properties, agencySlug: 'calgary' } as never).key;
  const route = buildCurrentRoute(key, { calgary: { type: 'FeatureCollection', features } }, 'Weekday', period)!;
  const model = buildRouteCardModel({ directions: route.directions, routeShortName: '699', routeLongName: null, directionGroups: buildDirectionGroups(route, period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return routeCardNotices({ directions: route.directions, model, period, maxHeadway: Infinity, selectedRouteOutOfFilter, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '', listingEndedDate: '', listingEnded: false });
};

describe('a one-trip partial-weekday row runs in its period on the route card (CIV-4820)', () => {
  it('says when and how many, never "no trips", for the trip it has', () => {
    const notices = cardFor([oneTrip, middayOnly]);
    expect(notices.filter).toBeNull();
    expect(notices.period).toMatchObject({ code: 'N9', activeRange: '7–8 AM', trips: 1 });
    expect(notices.period!.text).toContain('7');
    expect(stopRunsOnlyText(notices.period!.activeRange!, notices.period!.trips!)).toMatch(/1 trip/);
  });

  it('still says no trips where no row has a trip in the period', () => {
    const notices = cardFor([row(1, { midday: true }, { 12: 1 }), middayOnly]);
    expect(notices.filter?.code).toBe('N11');
    expect(notices.period).toBeNull();
  });
});

// CIV-6756 (Atlas-Internal#2020): Comox Valley 14 weekday, Tuesdays and Thursdays. Its 3 midday trips (9:00, 10:44 and 11:14 AM) come
// with no trips by hour, only the flag saying which periods it runs in; the card read "This route has no trips from 9 AM–3 PM".
describe('a part-week row never reads "no trips" in a period it runs in (CIV-6756)', () => {
  const noHours = (directionId: number) => row(directionId, { amPeak: true, midday: true }, {}, { tier: 'infrequent', serviceClass: 'time-limited' });

  it('reads Irregular where the data has no trips by hour', () => {
    const notices = cardFor([noHours(0), noHours(1)]);
    expect(notices.filter).toBeNull();
    expect(notices.period).toMatchObject({ code: 'N9', text: 'Irregular', wholePeriod: true });
    expect(notices.directions).toEqual([]);
  });

  it('names no hours where one running row has them and another does not', () => {
    const notices = cardFor([oneTrip, noHours(0)]);
    expect(notices.filter).toBeNull();
    expect(notices.period).toMatchObject({ text: 'Irregular', wholePeriod: true });
  });

  it('names the hours in place of the period line too, not only the filter line', () => {
    const notices = cardFor([oneTrip], false);
    expect(notices.filter).toBeNull();
    expect(notices.period).toMatchObject({ code: 'N9', activeRange: '7–8 AM', trips: 1 });
  });

  // CIV-6761: the flag is set overnight only by a trip between 2 and 6 AM (AC Transit 702, one 4:04 AM trip), so "no trips from 2–6 AM"
  // would be false. The card says it runs; a list stays blank there, as for any route that doesn't run through the night (#1322).
  it('says so overnight too, where a list stays blank', () => {
    const early = row(1, { overnight: true }, {}, { tier: 'infrequent', serviceClass: 'time-limited' });
    const notices = cardFor([early], true, 'overnight');
    expect(notices.filter).toBeNull();
    expect(notices.period).toMatchObject({ code: 'N9', text: 'Irregular', wholePeriod: true });
    expect(partWeekListIrregular([early.properties as never], 'overnight')).toBe(false);
    expect(cardFor([row(1, { amPeak: true }, {}, { tier: 'infrequent', serviceClass: 'time-limited' })], true, 'overnight').filter?.code).toBe('N11');
  });

  it('gives the stop card the same word', () => {
    const features = [noHours(0), noHours(1)];
    normalizeRouteFilterFeatures(features as never);
    expect(routeCardNoNumberWords(features.map(f => f.properties) as never, 'amPeak')).toBe('Irregular');
  });
});
