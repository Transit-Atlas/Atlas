import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { buildRouteCardModel, cardGroupLines, sharedRowNumber } from '../routeCardRows';
import { sharedRowFigure } from '../routeCardRowHelpers';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { noNumberRowLabel } from '../noticeCopy';
import { headwayEvery } from '../headwayText';
import { PERIOD_COVERAGE_MAX_HEADWAY } from '../periodEligibility';

// CIV-6968 (Atlas-Internal#2167): the Shared stretch line named a gap over an hour ("every 35 min, with one 257 min gap", CTtransit 278
// weekday midday) above a row that read "Irregular". Ryan's CIV-2171 (2026-11-23) covers every line on the card.
const every = 35;
const card = (gap: number, own: { trips: number; wait?: number }) => {
  const hours = { 9: 2, 10: 1, 14: 2 };
  const d = readCardAtMapStop({
    agencySlug: 'cttransit', routeId: '278', routeShortName: '278', day: 'Weekday', directionId: 0, headsign: 'New Haven', tier: '60', serviceClass: 'regular', stretchRole: 'main',
    headwayByPeriod: { midday: gap }, headwayByPeriodSustained: { midday: true }, periodCoverageHeadway: { midday: gap }, departuresByHour: hours, departuresInDay: 5,
    directionFilterHeadwayByPeriod: { midday: gap }, routeFilterHeadwayByPeriod: { midday: gap },
    stopOwnDepartures: { ref: { midday: own.trips } }, ...(own.wait != null ? { stopOwnPeriodHeadways: { ref: { midday: own.wait } } } : {}),
    stretchMeta: { main: { stops: 20, refStop: 'ref', trips: 5, departuresByHour: hours, period: { midday: gap }, coverage: { midday: gap }, maxGap: { midday: gap }, rows: { cadence: { midday: gap }, longestGap: { midday: gap }, consistent: ['midday'], hourly: {} } }, tails: [] },
    stretchPeriodGap: { midday: { every, gap } },
  } as unknown as ShapeProperties);
  const route = { routeShortName: '278', routeLongName: null, directions: [d] };
  const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route as never, 'midday'), agencyFeatures: undefined, period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false } as never);
  return { shared: model.groups[0].shared!, lines: cardGroupLines(model.groups[0], 0, model.limitedWord, false).map(l => l.value) };
};

describe('a Shared stretch line with a gap over an hour (CIV-6968)', () => {
  const word = noNumberRowLabel({ nightView: false });
  it('reads "Irregular" in place of the gap, with no number and its longest wait kept', () => {
    const { shared, lines } = card(257, { trips: 1 });
    expect(lines[0]).toBe(word);
    expect(shared.irregular).toEqual({ word, longestWait: 257 });
    expect(sharedRowFigure(shared)).toEqual({ limited: true, limitedLabel: word });
    expect(sharedRowNumber(shared)).toBeNull();
  });
  it('names a gap of an hour or less as before', () => {
    const { shared, lines } = card(PERIOD_COVERAGE_MAX_HEADWAY, { trips: 1 });
    expect(shared.irregular).toBeUndefined();
    expect(lines[0]).toContain('gap');
  });
  it('reads "Irregular" above a row with a figure too, whose other buses are nowhere else on the card', () => {
    const { shared, lines } = card(65, { trips: 4, wait: 65 });
    expect(lines).toEqual([word, headwayEvery(65)]);
    expect(shared.irregular?.longestWait).toBe(65);
  });
});
