// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../../shared/cardTypes';
import { buildDirectionGroups } from '../../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../../shared/routeCardModel';
import { RouteCardRows } from '../panels/RouteCardHeadway';

// CIV-6775: a row whose name only repeats its heading has no label. Where its few trips replaced its number, the card left it out
// and the heading stood over nothing.
afterEach(cleanup);
const dir = (directionId: number, headsign: string, hours: Record<string, number>, midday: number | null) => ({
  headsign, directionId, routeId: '2', routeShortName: '2', routeType: 3, tier: '60', serviceClass: 'regular', agencySlug: 'x', day: 'Weekday',
  headwayByPeriod: { midday }, departuresByHour: hours, stopOrder: ['a', 'b'],
  stopOwnDepartures: Object.fromEntries(['a', 'b'].map(s => [s, { midday: Object.entries(hours).reduce((n, [h, t]) => n + (+h >= 9 && +h < 15 ? t : 0), 0) }])),
} as unknown as ShapeProperties);
const model = () => {
  const directions = [dir(0, 'Northbound', { 9: 2, 10: 2, 11: 2, 12: 2, 13: 2, 14: 2 }, 30), dir(1, 'Southbound', { 9: 1, 11: 1 }, 120)];
  return buildRouteCardModel({
    directions, routeShortName: '2', routeLongName: null, directionGroups: buildDirectionGroups({ directions }, 'midday').map(g => ({ ...g, boundLabel: g.dirId === 0 ? 'Northbound' : 'Southbound' })),
    period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });
};

describe('a row with no name that says its trips (CIV-6775)', () => {
  it('is drawn under its heading', () => {
    const card = model();
    const group = card.groups.find(g => g.dirId === 1)!;
    const shown = group.rows[0].display(null);
    // The case itself: no label, no number, words for the trips, in a direction the card didn't fill in.
    expect([group.rows[0].label, shown.value.displayH ?? undefined, shown.value.tripCount, !!group.filledIn, !!card.collapseGroups]).toEqual(['', undefined, 2, false, false]);
    const { container } = render(<RouteCardRows model={card} reportRef={{ current: null }} />);
    const text = (container.textContent ?? '').replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : ''));
    expect(text).toContain('2 trips');
  });
});
