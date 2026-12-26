import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { buildRouteCardModel } from '../routeCardModel';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { cardStretchLine } from '../routeCardTrunk';

// CIV-6820 (Atlas-Internal#2049): a direction whose card has one row, and that row leaves out some of the main stretch's buses, showed
// them nowhere: Metra UP-N outbound weekday AM said "1 trip" of seven trains, SEPTA 57 northbound midday "every 61 min" where its shared
// stretch runs every 15. Ryan's CIV-4206 keeps the Shared stretch line above a single row, and his CIV-4425 keeps that row to its own buses.
const hours = { 9: 4, 10: 4, 11: 4, 12: 4, 13: 4, 14: 4 };
interface Over { own?: number; ownWait?: number; every?: number; trips?: Record<number, number>; role?: string; main?: object; slug?: string; counts?: ShapeProperties['stopOwnDepartures']; rowEvery?: number | null; rowTrips?: Record<number, number> }
const row = ({ own = 6, ownWait, every = 15, trips = hours, role = 'main', main = {}, slug = 'septa', counts = { ref: { midday: own } }, rowEvery = every, rowTrips = trips }: Over = {}) => readCardAtMapStop({
  agencySlug: slug, routeId: '57', routeShortName: '57', day: 'Weekday', directionId: 0, headsign: 'Fern Rock', tier: '15', serviceClass: 'regular', stretchRole: role,
  headwayByPeriod: { midday: rowEvery }, headwayByPeriodSustained: { midday: true }, periodCoverageHeadway: { midday: every }, departuresByHour: rowTrips, departuresInDay: 24,
  directionFilterHeadwayByPeriod: { midday: every }, routeFilterHeadwayByPeriod: { midday: every },
  stopOrder: ['ref', 'other', 'last'], stopOwnDepartures: counts, ...(ownWait != null ? { stopOwnPeriodHeadways: { ref: { midday: ownWait } } } : {}),
  stretchMeta: { main: { stops: 20, refStop: 'ref', trips: 24, departuresByHour: trips, period: { midday: every }, coverage: { midday: every }, maxGap: { midday: every }, rows: { cadence: { midday: every }, longestGap: { midday: every }, consistent: ['midday'], hourly: {} }, ...main }, tails: [] },
} as unknown as ShapeProperties);
const line = (d: ShapeProperties) => cardStretchLine({ realTier: [d], directionFeatures: [d] }, 'midday');

describe('the Shared stretch line above a direction\'s only row (CIV-6820)', () => {
  it('shows where the row\'s own buses come much less often than the stretch\'s', () => {
    expect(line(row({ ownWait: 61 }))).toEqual({ headway: 15 });
  });
  it('shows where the row has too few buses for a number', () => {
    expect(line(row({ own: 1 }))).toEqual({ headway: 15 });
  });
  // CIV-6775: SEPTA 17 to 2nd-Market, weekday 11 PM to 2 AM, said "1 trip" and nothing of the four buses to Front-Market.
  it('shows where the row\'s few buses pass other stops, and none of them the stretch\'s stop', () => {
    const late = (counts: ShapeProperties['stopOwnDepartures']) => line(row({ counts, every: 62, rowEvery: null, rowTrips: { 9: 1 }, trips: { 9: 1, 10: 1, 12: 1, 13: 1 } }));
    expect(late({ ref: { evening: 11 }, other: { midday: 1 } })).toEqual({ headway: 62 });
  });
  // CIV-6775: where no stop has a count for the period, the trips the row says are its own (Dayton 44 weekday midday: "2 trips" of 4 buses).
  it('shows where no count covers the period and the row says fewer trips than run on the stretch', () => {
    const late = (counts: ShapeProperties['stopOwnDepartures'], rowTrips: Record<number, number>) => line(row({ counts, every: 62, rowEvery: null, rowTrips, trips: { 9: 1, 10: 1, 12: 1, 13: 1 } }));
    // Its other stops see no bus in the period, so its own trip can't be told (LeeTran 140): the row says none, and there is no line.
    expect(late({ ref: { evening: 11 }, other: { evening: 1 } }, { 9: 1 })).toBeNull();
    expect(late({ other: { midday: 1 } }, { 9: 1 })).toEqual({ headway: 62 });
    expect(late({ ref: { evening: 11 } }, { 9: 1, 10: 1, 12: 1, 13: 1 })).toBeNull();
  });
  // CIV-6775: London 19, Saturday evening, keeps "every 30 min until 8:04 PM" beside "4 trips"; VVTA 64, weekday evening, has no "every 69" beside "3 trips".
  it('beside a row that says every bus, of 1 to 3, shows only a wait of an hour or less', () => {
    const three = (every: number) => {
      const d = row({ every, rowEvery: null, trips: { 9: 1, 10: 1, 12: 1 }, rowTrips: { 9: 1, 10: 1, 12: 1 }, counts: { ref: { midday: 2 } }, main: { edge: { midday: { until: 750, every } } } });
      return line(d)?.headway;
    };
    expect(three(30)).toBe(30);
    expect(three(69)).toBeUndefined();
  });
  it('is on the card, above the row', () => {
    const d = row({ ownWait: 61 });
    const route = { routeShortName: '57', routeLongName: null, directions: [d] };
    const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route as never, 'midday'), agencyFeatures: undefined, period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false } as never);
    expect(model.groups[0].shared?.headway).toBe(15);
    expect(model.groups[0].rows).toHaveLength(1);
    expect(model.groups[0].rows[0].display(null).value.headway).toBe(61);
    const list = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route as never, 'midday'), agencyFeatures: undefined, period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false, waitAcross: false } as never);
    expect(list.groups[0].shared).toBeNull();
  });

  it('stays off where the row has all of the stretch\'s buses, or its own count is unknown', () => {
    expect(line(row({ own: 24 }))).toBeNull();
    expect(line(row({ own: 0 }))).toBeNull();
  });
  it('stays off where the row\'s own wait is close to the stretch\'s', () => {
    expect(line(row({ own: 20, ownWait: 18 }))).toBeNull();
  });
  // CIV-6775: NJ Transit 551 to Philadelphia GP Outlets, weekday late, gained "every 59 min" at a stop that only lets people off.
  it('stays off where nobody can board at the stop it would be read at', () => {
    expect(line({ ...row({ own: 1 }), dropOffOnlyStops: ['ref'] })).toBeNull();
    expect(line({ ...row({ own: 1 }), dropOffOnlyStops: ['other'] })).toEqual({ headway: 15 });
  });
  it('stays off where the stretch has no figure', () => {
    expect(line(row({ own: 1, main: { period: {}, rows: { cadence: {}, longestGap: {}, consistent: [], hourly: {} } } }))).toBeNull();
    expect(line(row({ own: 1, main: { noRegular: ['midday'] } }))).toBeNull();
  });
  it('stays off over an hour from fewer than four buses, as a row does', () => {
    expect(line(row({ own: 1, every: 90, trips: { 10: 1, 12: 1, 13: 1 } }))).toBeNull();
    expect(line(row({ own: 1, every: 90, trips: { 9: 1, 10: 1, 12: 1, 13: 1 } }))).toEqual({ headway: 90 });
  });
  it('leaves a branch\'s own row to its range, and two rows with a number to the rule they had', () => {
    expect(line(row({ role: 'tail', ownWait: 61 }))).toBeNull();
    const d = row({ ownWait: 61 });
    expect(cardStretchLine({ realTier: [d, d], directionFeatures: [d, d] }, 'midday')).toBeNull();
  });
  it('shows above several rows none of which has a number (CIV-6819)', () => {
    const d = row({ own: 1 });
    expect(cardStretchLine({ realTier: [d, d], directionFeatures: [d, d] }, 'midday')).toEqual({ headway: 15 });
  });
});
