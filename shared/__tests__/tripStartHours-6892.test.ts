import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardRows';
import { routeCardNoNumberWords, routeCardNotices } from '../routeCardNotices';
import type { ShapeProperties, TimePeriod } from '../cardTypes';

// CIV-6892 (Atlas-Internal#2134): King County Metro 56 (100242) weekdays. The first bus to downtown leaves its first stop at 5:53 AM and
// passes the stop the map measures after 6, so the trips by hour begin at 6 and the card read "This route has no trips from 2–6 AM".
const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
const toDowntown = (extra: Partial<ShapeProperties> = {}) => ({
  routeId: '100242', routeShortName: '56', directionId: 1, headsign: 'Downtown Seattle Via SR-99', day: 'Weekday', tier: 'span', headwayByPeriod: { ...none }, periodCoverageHeadway: { ...none },
  departuresByHour: { 6: 1, 7: 1, 8: 1 }, departureSpan: { first: 382, last: 522 }, tripStartFirst: 353, tripStartLast: 488, ...extra,
}) as unknown as ShapeProperties;

const hourly = () => toDowntown({ tier: '60', headwayByPeriod: { ...none, amPeak: 60 }, periodCoverageHeadway: { ...none, amPeak: 60 } } as never);

/** The text without the marks that keep a range on one line. */
const plain = (text: string) => text.replaceAll('\u2060', '').replace(/\s/g, ' ');

const notices = (directions: ShapeProperties[], period: TimePeriod, selectedRouteOutOfFilter = true) => {
  const route = { routeShortName: '56', routeLongName: null, directions };
  const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route, period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return routeCardNotices({ directions, model, period, maxHeadway: Infinity, selectedRouteOutOfFilter, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '', listingEndedDate: '', listingEnded: false });
};

describe('a trip that starts in the period and runs into the next one (CIV-6892)', () => {
  it('names the hours from its start, in whole hours, in place of either no-trips line', () => {
    // The filter line where the map hides the route, and the period line on a rated route the map still draws.
    for (const { filter, period } of [notices([toDowntown()], 'overnight'), notices([hourly()], 'overnight', false)]) {
      expect(filter).toBeNull();
      expect(period).toMatchObject({ code: 'N9', activeRange: '5–6 AM' });
      expect(plain(period!.text)).toBe('This route runs only from 5–6 AM.');
      expect(period!.trips).toBeUndefined();
    }
  });
  it("reads the day's last trip too", () => {
    const { period } = notices([toDowntown({ departuresByHour: { 12: 1, 15: 1 }, departureSpan: { first: 720, last: 905 }, tripStartFirst: 700, tripStartLast: 890 } as never)], 'midday');
    expect(period?.text ?? '').not.toContain('no trips');
    const late = notices([toDowntown({ departuresByHour: { 15: 1 }, departureSpan: { first: 905, last: 905 }, tripStartFirst: 890, tripStartLast: 890 } as never)], 'midday');
    expect(late.period).toMatchObject({ code: 'N9', activeRange: '2–3 PM' });
  });
  it('names no hours where a trip may leave earlier still: TriMet 77 has one at 4:13 AM, before the hours the data counts', () => {
    const { filter, period } = notices([toDowntown(), toDowntown({ directionId: 0, tripStartFirst: null } as never)], 'overnight');
    expect(filter).toBeNull();
    expect(period).toMatchObject({ code: 'N9', text: 'Irregular', wholePeriod: true });
  });
  it('still says no trips where none starts in the period, or the data has no starts', () => {
    for (const row of [toDowntown({ tripStartFirst: 362 }), toDowntown({ tripStartFirst: null, tripStartLast: null })]) expect(notices([row], 'overnight').filter?.code).toBe('N11');
  });
  it('says nothing about hours for a trip that has passed the measuring stop before the period ends', () => {
    expect(notices([toDowntown({ departureSpan: { first: 358, last: 522 } } as never)], 'overnight').filter?.code).toBe('N11');
  });
  it("never reaches the stop card: a stop the bus reaches at 6:20 doesn't run only from 5–6 AM", () => {
    for (const row of [toDowntown(), hourly()]) expect(plain(routeCardNoNumberWords([row], 'overnight') ?? '')).not.toContain('5–6 AM');
  });
});
