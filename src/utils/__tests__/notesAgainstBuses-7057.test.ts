import { describe, expect, it } from 'vitest';
import type { TimePeriod } from '../../../shared/cardTypes';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { shownRouteCard } from '../../../shared/routeCardHoverRows';
import { routeCardNotices, type RouteCardNoticeInput } from '../../../shared/routeCardNotices';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import data from '../../../shared/__tests__/fixtures/repeated-hours-7057.json';

// CIV-7057: made-up directions in the shapes the listed cards had (release-my1wkmxm).
const hours = (...list: number[]) => Object.fromEntries(list.map(h => [h, 2]));
const at = (hour: number, minute = 0) => hour * 60 + minute;

/** The notes under a card that reads `line` on its Shared stretch row, or has no rows. */
function notes(period: RouteCardNoticeInput['period'], direction: Record<string, unknown>, line: string | null, chart: Record<string, unknown> = direction) {
  const groups = line == null ? [] : [{ dirId: 0, shared: { headway: 29, edgeText: line }, rows: [], spanRows: [], hasVisibleRows: true }];
  const n = routeCardNotices({
    directions: [direction], period, maxHeadway: Infinity, selectedRouteOutOfFilter: true, hideFilterNotices: false,
    unevenEnabled: false, routeIsStale: false, expDateStr: '',
    model: {
      doesNotRun: line == null, hasPeriodService: false, hasPartialPeriodService: true, activeRangeDirections: [chart],
      rowHeadways: [], unevenGap: () => 0, groups, showDirectionSections: false,
    },
  } as unknown as RouteCardNoticeInput);
  return [n.filter?.text, n.period?.text].filter(Boolean).join(' ').replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
}

const late = { departuresByHour: hours(23), ownDeparturesByHour: hours(23, 24), headwayByHour: { 23: 30 }, tripStartFirst: at(5, 30), tripStartLast: at(23, 22) };

describe('a note about when a route runs never contradicts a row or a bus on the card (CIV-7057)', () => {
  const cards = {
    'a row past the hours named': notes('late', late, 'every 29 min until 12:14 AM'),
    'a row past them, the later trips counted': notes('late', { ...late, departuresByHour: hours(23, 24) }, 'every 25 min until 12:01 AM', late),
    'a bus past them and no row time': notes('late', late, 'every 29 min'),
  };
  it('lists trips in a part of the day and never also says there are none then', () => {
    for (const [card, text] of Object.entries(cards)) expect(text, card).not.toContain('no trips');
  });
  it('keeps "only from" alone where a row runs past it', () => {
    expect(cards['a row past the hours named']).toBe('This route runs only from 11 PM–12 AM.');
    expect(cards['a row past them, the later trips counted']).toBe('This route runs only from 11 PM–12 AM.');
  });
  it('still says there are no trips after where no row or bus is there', () => {
    expect(notes('late', { ...late, ownDeparturesByHour: hours(23) }, 'every 29 min')).toBe('This route runs only from 11 PM–12 AM. It has no trips after 12 AM.');
  });
});

describe('the hours named are read from the buses setting off (CIV-7057)', () => {
  // A file that publishes its trip starts, without those of these hours.
  const tripStarts = { patterns: [] };
  const evening = { tripStarts, departuresByHour: hours(19), headwayByHour: { 19: 58 }, ownDeparturesByHour: hours(19, 20, 21, 22), tripStartFirst: at(5), tripStartLast: at(24, 56) };
  it('drops the note where buses set off all through the period and a row gives a number', () => {
    expect(notes('evening', evening, 'every 59 min')).toBe('');
  });
  it('keeps today\'s note where the route publishes no trip starts (Strategy, December 25)', () => {
    expect(notes('evening', { ...evening, tripStarts: undefined }, 'every 59 min')).toBe('This route runs only from 7–8 PM.');
  });
  it('a bus only still under way adds no hour', () => {
    const arriving = { tripStarts, departuresByHour: hours(15), ownDeparturesByHour: hours(15, 16), tripStartFirst: at(5, 30), tripStartLast: at(15, 57) };
    expect(notes('pmPeak', arriving, null)).toBe('This route runs only from 3–4 PM.');
  });
  it('a bus counted partway the hour after it set off adds no hour (NJ Transit 871 weekday midday: off at 10:30)', () => {
    const direction = { tripStarts: { patterns: [{ t: 'End', n: { 10: 1, 13: 1 } }] }, departuresByHour: { 10: 1, 13: 1 }, ownDeparturesByHour: { 10: 1, 11: 1, 14: 1 }, tripStartFirst: at(6, 30), tripStartLast: at(18) };
    expect(notes('midday', direction, null)).toContain('only from 10–11 AM and 1–2 PM');
  });
  it('a bus setting off after the chart\'s hours is never left out', () => {
    const morning = { tripStarts, departuresByHour: hours(6, 7, 8), tripStartFirst: at(5, 5), tripStartLast: at(17) };
    expect(notes('amPeak', morning, null, { departuresByHour: hours(6, 7) })).not.toContain('only from 6–8 AM');
  });

  it('never says "no trips" under a line that gives a frequency (MBTA 201 weekday late), and still does with no line', () => {
    expect(notes('late', { directionId: 0, departuresByHour: hours(8) }, 'every 30 min until 12:37 AM')).not.toContain('no trips');
    expect(notes('late', { directionId: 0, departuresByHour: hours(8) }, null)).toContain('no trips');
  });

  it('names the hour a published trip sets off in, though no stop counts a bus then (NYC SIM2 weekday midday)', () => {
    const direction = { directionId: 0, departuresByHour: hours(9), tripStarts: { patterns: [{ t: 'End', n: { 9: 1, 14: 2 } }] } };
    expect(notes('midday', direction, null)).toContain('only from 9–10 AM and 2–3 PM');
  });
});

/** The notes on a real card, from the published route file (December 24, 2026). */
function cardNotes(key: keyof typeof data, period: TimePeriod) {
  const [slug, routeId, day] = key.split('|');
  const layer = structuredClone(data[key]) as never as GeoJSON.FeatureCollection;
  normalizeRouteFilterFeatures(layer.features as never);
  const route = buildCurrentRoute(`${slug}::${routeId}`, { [slug]: layer } as never, day as never, period)!;
  const card = { directions: route.directions, agencyFeatures: layer.features, period, maxHeadway: Infinity, nightView: false };
  const model = shownRouteCard(route as never, { ...route, ...card, directionGroups: buildDirectionGroups(route, period), stableColors: false, hideSpan: false } as never);
  const n = routeCardNotices({ ...card, model, selectedRouteOutOfFilter: true, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '' } as unknown as RouteCardNoticeInput);
  return [n.filter?.text, n.period?.text].filter(Boolean).join(' ');
}

describe('a row that already gives the hours gets no second, narrower line (CIV-7057)', () => {
  it('Bee-Line 15 weekday 3-7 PM: an hour added from the trip starts does not bring the line back', () => {
    expect(cardNotes('beeline|15|Weekday', 'pmPeak')).toBe('');
  });
  it('West Kootenay 2 weekday 3-7 PM: a part-week trip does not name its hour alone under "every 30 min until 5:57 PM"', () => {
    expect(cardNotes('west-kootenay|2-WKT|Weekday', 'pmPeak')).toBe('');
  });
});
