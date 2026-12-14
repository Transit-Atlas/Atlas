import { describe, expect, it } from 'vitest';
import { buildRouteFacts } from '../routeFacts';
import { buildCurrentRoute } from '../routeCardRoute';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardRows';
import { routeCardNotices } from '../routeCardNotices';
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

const cardFor = (features: GeoJSON.Feature[]) => {
  normalizeRouteFilterFeatures(features as never);
  const key = buildRouteFacts({ ...features[0].properties, agencySlug: 'calgary' } as never).key;
  const route = buildCurrentRoute(key, { calgary: { type: 'FeatureCollection', features } }, 'Weekday', 'amPeak')!;
  const model = buildRouteCardModel({ directions: route.directions, routeShortName: '699', routeLongName: null, directionGroups: buildDirectionGroups(route, 'amPeak'), period: 'amPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return routeCardNotices({ directions: route.directions, model, period: 'amPeak', maxHeadway: Infinity, selectedRouteOutOfFilter: true, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '', listingEndedDate: '', listingEnded: false });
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
