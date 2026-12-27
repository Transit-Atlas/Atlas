// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../../../../shared/cardTypes';
import { buildDirectionGroups } from '../../../../../shared/routeCardDirectionGroups';
import { cardChartReadings, shownRouteCard, withHoveredParts } from '../../../../../shared/routeCardHoverRows';
import { readCardAtMapStop } from '../../../../../shared/routeCardMapStop';
import { sharedShownFigure } from '../../../../../shared/routeCardRows';
import { RouteCardRows } from '../RouteCardHeadway';

// CIV-6967: the Shared stretch line kept the chosen part of the day's figure while the rows under it read the hovered hour (TransLink 2
// to Dunbar, weekday midday card at 8 PM: the line "every 11", the chart and the row 15).
const trips: Record<string, number> = { 5: 1, 7: 6, 8: 6, 9: 5, 10: 5, 11: 5, 12: 5, 13: 5, 14: 5, 15: 8, 16: 9, 17: 9, 18: 8, 19: 4, 20: 4, 21: 4 };
const every = (h: string) => Math.round(60 / trips[h]);
const hourly = Object.fromEntries(Object.keys(trips).filter(h => trips[h] > 1).map(h => [h, every(h)]));
const main = {
  stops: 40, refStop: 'A', trips: 90, departuresByHour: trips, hourly,
  rows: { longestGap: {}, cadence: { amPeak: 10, midday: 12, pmPeak: 7, evening: 15 }, consistent: ['amPeak', 'midday', 'pmPeak', 'evening'], hourly },
};
const branch = (headsign: string) => ({
  headsign, directionId: 0, routeId: '2', routeShortName: '2', stretchRole: 'main', tier: '15', agencySlug: 'x', day: 'Weekday',
  headwayByPeriod: { amPeak: 10, midday: 12, pmPeak: 7, evening: 15 }, departuresByHour: trips, stretchMeta: { main, tails: [] },
} as unknown as ShapeProperties);

const card = (period: TimePeriod = 'midday') => {
  const directions = [readCardAtMapStop(branch('Dunbar'))];
  const route = { directions };
  const input = {
    directions, routeShortName: '2', routeLongName: null, directionGroups: buildDirectionGroups(route, period),
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  };
  const built = shownRouteCard(route, input);
  const shared = { label: 'Shared stretch', headway: 12, edgeText: 'every 12 min until 2:40 PM', estimated: [880], hover: { directionId: 0 } } as NonNullable<(typeof built.groups)[number]['shared']>;
  const plain = { ...built, groups: built.groups.map(g => ({ ...g, shared: g.shared ?? shared })) };
  const model = withHoveredParts(route, input, plain);
  return { plain, model, chart: cardChartReadings(route, input).of(model.groups[0].source, period).byHour };
};
const clean = (s: string | null | undefined) => String(s).replace(/[\u2060\u200b]/g, '').replace(/\u00a0/g, ' ');

describe('the Shared stretch line reads the hovered hour (CIV-6967)', () => {
  const { plain, model, chart } = card();
  const line = model.groups[0].shared!;
  it('reads the chart’s own figure at every hour the chart has one, never the chosen part’s words', () => {
    const drawn = Object.entries(chart).filter(([, v]) => v != null);
    expect(drawn.length).toBeGreaterThan(10);
    expect(new Set(drawn.map(([, v]) => v)).size).toBeGreaterThan(3);
    for (const [h, v] of drawn) expect(sharedShownFigure(line, Number(h))).toEqual({ headway: v });
  });
  it('says "1 trip" at an hour with one bus', () => {
    expect(chart[5]).toBeNull();
    expect(sharedShownFigure(line, 5)).toEqual({ limited: true, limitedLabel: '1 trip' });
  });
  it('says nothing runs where the whole part of the day has no bus', () => {
    expect(clean(sharedShownFigure(line, 23)?.limitedLabel)).toBe('No trips from 11 PM–2 AM');
  });
  it('is unchanged off the chart', () => {
    expect(sharedShownFigure(line)).toEqual(sharedShownFigure(plain.groups[0].shared!));
    expect(sharedShownFigure(line)).toEqual({ headway: 12, headwayLabel: 'every 12 min until 2:40 PM', estimated: [880] });
  });
  it('keeps a worked-out time marked at an hour that reads the part’s own words, and marks no other hour (CIV-6523)', () => {
    const evening = card('evening').model.groups[0].shared!;
    expect(sharedShownFigure(evening, 22)).toEqual(sharedShownFigure(evening));
    expect(sharedShownFigure(evening, 22)?.estimated).toEqual([880]);
    expect(sharedShownFigure(evening, 19)?.estimated).toBeUndefined();
  });
});

// MBTA 95 eastbound, weekday Late card: its rows hold no evening trips, so 7 PM to 10 PM all read the whole evening's words.
describe('an hour the chosen part’s rows leave out (CIV-6967)', () => {
  const whole = readCardAtMapStop(branch('Dunbar'));
  const late = { ...whole, stretchMeta: undefined, departuresByHour: { 23: 1 }, headwayByHour: {}, headwayByPeriod: {} } as unknown as ShapeProperties;
  const route = { directions: [late], inFeedOrder: { directions: [whole], lastStopDirections: [whole] } };
  const input = {
    directions: [late], routeShortName: '2', routeLongName: null, directionGroups: buildDirectionGroups(route, 'late'),
    period: 'late' as const, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  };
  const built = shownRouteCard(route, input);
  const shared = { label: 'Shared stretch', headway: 30, hover: { directionId: 0 } } as NonNullable<(typeof built.groups)[number]['shared']>;
  const line = withHoveredParts(route, input, { ...built, groups: built.groups.map(g => ({ ...g, shared })) }).groups[0].shared!;
  it('reads that hour’s own figure, or its trips', () => {
    expect(sharedShownFigure(line, 19)).toEqual({ headway: every('19') });
    expect(sharedShownFigure(line, 15)).toEqual({ headway: every('15') }); // the PM peak's own is 7
    expect(sharedShownFigure(line, 5)).toEqual({ limited: true, limitedLabel: '1 trip' });
  });
});

// CIV-7212: NJ Transit 551 weekday eastbound: 3 buses leave Philadelphia before 6 AM and none has reached the stop the stretch is counted at, so
// the line read "No trips from 2–6 AM" over a row with trips.
const lateHour = (over: Record<string, unknown>) => {
  const d = readCardAtMapStop({ ...branch('Dunbar'), stopOrder: ['P', 'Q', 'A', 'Z'], ...over } as unknown as ShapeProperties);
  const route = { directions: [d] };
  const input = {
    directions: [d], routeShortName: '2', routeLongName: null, directionGroups: buildDirectionGroups(route, 'midday'),
    period: 'midday' as const, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  };
  const built = shownRouteCard(route, input);
  const shared = { label: 'Shared stretch', headway: 12, hover: { directionId: 0 } } as NonNullable<(typeof built.groups)[number]['shared']>;
  return withHoveredParts(route, input, { ...built, groups: built.groups.map(g => ({ ...g, shared: g.shared ?? shared })) });
};
describe('an hour the stretch’s own stop has no bus for (CIV-7212)', () => {
  const at = (hour: number, over: Record<string, unknown>) => sharedShownFigure(lateHour(over).groups[0].shared!, hour);
  const at23 = (over: Record<string, unknown>) => at(23, over);
  it('leaves the line out where the direction’s buses leave another stop then', () => {
    expect(at23({ stopOwnDepartures: { P: { late: 3 } } })).toBeNull();
    expect(at23({ stopLoneDepartures: { Q: [1395] } })).toBeNull();
    expect(at(24, { departuresByHour: { ...trips, 23: 1 } })).toBeNull(); // the row's own hours: a bus at 11 PM, midnight hovered
  });
  it('still says nothing runs where no bus leaves any stop then: one that only arrives, or a stop where nobody boards, isn’t service', () => {
    for (const over of [{}, { stopOwnDepartures: { P: { evening: 3 } } }, { stopOwnDepartures: { Z: { late: 3 } } }, { stopOwnDepartures: { P: { late: 3 } }, arriveOnlyStops: ['P'] }, { stopOwnDepartures: { P: { late: 3 } }, dropOffOnlyStops: ['P'] }]) {
      expect(clean(at23(over)?.limitedLabel)).toBe('No trips from 11 PM–2 AM');
    }
  });
  it('hides it on the card without moving the rows under it, and shows it again after', () => {
    const model = lateHour({ stopOwnDepartures: { P: { late: 3 } } });
    const hidden = (hour: number | null) => {
      cleanup();
      const { container } = render(<RouteCardRows model={model} hoveredHour={hour} reportRef={{ current: null }} />);
      expect(clean(container.textContent)).toContain('Shared stretch'); // its space is held
      return container.querySelector('.invisible[aria-hidden="true"]')?.textContent ?? '';
    };
    expect(hidden(23)).toContain('Shared stretch');
    expect(hidden(null)).toBe('');
    expect(hidden(12)).toBe('');
    cleanup();
  });
});

describe('the Shared stretch line on the card', () => {
  afterEach(cleanup);
  const { model, chart } = card();
  const text = (hoveredHour: number | null) => clean(render(<RouteCardRows model={model} hoveredHour={hoveredHour} reportRef={{ current: null }} />).container.firstElementChild?.textContent);
  it('shows the hour’s figure while an hour is hovered, and the card’s own words again after', () => {
    expect(text(null)).toContain('every 12 min until about 2:40 PM');
    cleanup();
    expect(text(17)).toContain(`every ${chart[17]} min`);
    cleanup();
    expect(text(5)).toContain('1 trip');
  });
});
