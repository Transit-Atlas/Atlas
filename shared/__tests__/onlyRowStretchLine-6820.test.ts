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
interface Over { own?: number; ownWait?: number; every?: number; trips?: Record<number, number>; role?: string; main?: object; slug?: string }
const row = ({ own = 6, ownWait, every = 15, trips = hours, role = 'main', main = {}, slug = 'septa' }: Over = {}) => readCardAtMapStop({
  agencySlug: slug, routeId: '57', routeShortName: '57', day: 'Weekday', directionId: 0, headsign: 'Fern Rock', tier: '15', serviceClass: 'regular', stretchRole: role,
  headwayByPeriod: { midday: every }, headwayByPeriodSustained: { midday: true }, periodCoverageHeadway: { midday: every }, departuresByHour: trips, departuresInDay: 24,
  directionFilterHeadwayByPeriod: { midday: every }, routeFilterHeadwayByPeriod: { midday: every },
  stopOwnDepartures: { ref: { midday: own } }, ...(ownWait != null ? { stopOwnPeriodHeadways: { ref: { midday: ownWait } } } : {}),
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
