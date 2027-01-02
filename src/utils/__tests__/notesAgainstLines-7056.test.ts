import { describe, expect, it } from 'vitest';
import type { TimePeriod } from '../../../shared/cardTypes';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { shownRouteCard } from '../../../shared/routeCardHoverRows';
import { routeCardNotices } from '../../../shared/routeCardNotices';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { cardGroupLines } from '../../../shared/routeCardRowHelpers';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import data from '../../../shared/__tests__/fixtures/notes-against-lines-7056.json';

/** The card's lines, and the note under them as a route that misses the filter reads it. */
function card(key: keyof typeof data, period: TimePeriod) {
  const [agencySlug, routeId, day] = key.split('|');
  const features = structuredClone(data[key]).map(f => ({ ...f, properties: { ...f.properties, agencySlug } })) as never;
  normalizeRouteFilterFeatures(features);
  const route = buildCurrentRoute(`${agencySlug}::${routeId}`, { [agencySlug]: { type: 'FeatureCollection', features } } as never, day as never, period)!;
  const shared = { directions: route.directions, agencyFeatures: features, period, maxHeadway: Infinity, nightView: false };
  const model = shownRouteCard(route as never, { ...shared, routeShortName: route.routeShortName, routeLongName: route.routeLongName, directionGroups: buildDirectionGroups(route, period), stableColors: false, hideSpan: false } as never);
  const { period: line, filter } = routeCardNotices({ ...shared, model, selectedRouteOutOfFilter: true, hideFilterNotices: false, unevenEnabled: false, variantShortNames: null, agency: undefined, routeOverrideNote: undefined, routeIsStale: false, expDateStr: '' } as never);
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
  return {
    lines: model.groups.flatMap((g, i) => cardGroupLines(g, i, model.limitedWord).map(l => plain(`${l.label ?? ''} ${l.value ?? ''}`.trim()))),
    notes: [line?.text, filter?.text].filter(Boolean).map(text => plain(text!)),
  };
}

// CIV-7056: a card never lists buses in a part of the day and also says the route has none then.
describe('a note never contradicts the lines above it (CIV-7056)', () => {
  it('King County 43 Saturday late: 3 trips, and no "no trips" under them', () => {
    expect(card('kingcountymetro|100223|Saturday', 'late')).toEqual({ lines: ['to Capitol Hill University Of Washington Medical Center 3 trips from 12–2 AM'], notes: [] });
  });

  it('King County 43 Sunday 6-9 AM: the one direction with buses keeps its line', () => {
    expect(card('kingcountymetro|100223|Sunday', 'amPeak')).toEqual({ lines: ['to University District Montlake every 30 min until 7:56 AM'], notes: [] });
  });

  it('exo 383 weekday midday: the hours named cover both directions on the card', () => {
    const { lines, notes } = card('exo-chambly|383|Weekday' as keyof typeof data, 'midday');
    // It's an on-demand route, so its lines give trips where they gave no wait (CIV-8259).
    expect(lines).toEqual(['to Terminus Chambly 2 trips from 9–11 AM', 'to Île aux Lièvres 2 trips from 12–3 PM']);
    expect(notes).toEqual(['This route runs only from 9–11 AM, 12–1 PM and 2–3 PM.']);
  });

  it('Santa Barbara 25 weekday evening: 4 trips one way, and no "no trips" under them', () => {
    expect(card('sbmtd|25|Weekday' as keyof typeof data, 'evening')).toEqual({ lines: ['to Ellwood / Camino Real Mkt 4 trips from 7–11 PM'], notes: [] });
  });

  it('GO 30 Saturday 6-9 AM lists all 4 trips that set off (CIV-7057), and no hours note that contradicts them', () => {
    const { lines, notes } = card('go|11260127-30|Saturday' as keyof typeof data, 'amPeak');
    expect(lines).toEqual(['30 · to Hwy. 407 Bus Term 2 trips from 6–9 AM', '30A · to Bramalea GO 1 trip from 6–9 AM', 'to U of Waterloo 1 trip from 6–9 AM']);
    expect(notes.join()).not.toContain('no trips');
  });

  it('VIA 515 weekday midday showed both directions before, so its notes stay as they were', () => {
    expect(card('via|515|Weekday' as keyof typeof data, 'midday').notes).toEqual([]);
  });
});
