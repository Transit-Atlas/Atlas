import { describe, expect, it } from 'vitest';
import type { DayType, TimePeriod } from '../cardTypes';
import { UNEVEN_LINE_CARDS } from '../lastStopLines';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardRows';
import { buildCurrentRoute } from '../routeCardRoute';
import fixtures from './fixtures/uneven-line-cards-6775.json';

// CIV-6775 (Strategy, 2026-12-25): a new Shared stretch line whose buses don't keep its wait is left off by name. Live release release-my307ee9, cut to
// the fields the card uses. `line` is what the card says without the name.
const names = Object.keys(fixtures) as Array<keyof typeof fixtures>;

function card(name: keyof typeof fixtures) {
  const [agency, routeId, rest] = name.split('::');
  const [direction, day, period] = rest.split('|') as [string, DayType, TimePeriod];
  const features = structuredClone(fixtures[name].features) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features);
  const route = buildCurrentRoute(`${agency}::${routeId}`, { [agency]: { type: 'FeatureCollection', features } }, day, period)!;
  const model = buildRouteCardModel({
    directions: route.directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName, directionGroups: buildDirectionGroups(route, period),
    agencyFeatures: features, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });
  const said = (group: (typeof model.groups)[number]) => group.rows.map(row => { const { limitedLabel, value } = row.display(null); return limitedLabel ?? value.headwayLabel ?? value.headway; });
  const own = model.groups.find(g => String(g.dirId) === direction)!;
  return { line: own.shared && (own.shared.edgeText ?? `every ${own.shared.headway} min`), rows: said(own), others: model.groups.filter(g => g !== own).map(g => [g.shared?.headway ?? null, said(g)]) };
}

/** The card with the name taken off the list. */
function unnamed(name: keyof typeof fixtures) {
  const set = UNEVEN_LINE_CARDS as Set<string>;
  expect(set.delete(name)).toBe(true);
  try { return card(name); } finally { set.add(name); }
}

describe('a Shared stretch line its buses do not keep is left off by name (CIV-6775)', () => {
  it.each(names)('%s: no line, and every row and the other direction stay', name => {
    const now = card(name), before = unnamed(name);
    expect(before.line?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toBe(fixtures[name].line);
    expect(now).toEqual({ ...before, line: null });
  });
});
