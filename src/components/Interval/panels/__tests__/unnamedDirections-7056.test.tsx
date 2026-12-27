// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { RouteCardRows } from '../RouteCardHeadway';
import { shownRouteCard } from '../../../../../shared/routeCardHoverRows';
import { buildDirectionGroups } from '../../../../../shared/routeCardDirectionGroups';
import { directionsWithOwnLine } from '../../../../../shared/routeCardEmptyCard';
import { buildCurrentRoute } from '../../../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../../../shared/routeFilterNormalize';
import miway from '../../../../../shared/__tests__/fixtures/miway-sunday-7056.json';

/**
 * CIV-7056: what the card draws, not only what its model holds. MiWay 101 and 109 name no destination, and on Sundays from 6 to 9 AM
 * (release-my1wkmxm) their lines have words and no plain number: each direction's heading stood with nothing under it.
 */
const card = (route: string) => {
  const features = structuredClone(miway).map(f => ({ ...f, properties: { ...f.properties, agencySlug: 'miway' } }));
  normalizeRouteFilterFeatures(features as never);
  const current = buildCurrentRoute(`miway::${route}`, { miway: { type: 'FeatureCollection', features } } as never, 'Sunday', 'amPeak')!;
  const model = shownRouteCard(current, { directions: current.directions, routeShortName: current.routeShortName, routeLongName: current.routeLongName, directionGroups: buildDirectionGroups(current, 'amPeak'), agencyFeatures: features as never, period: 'amPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return { model, current };
};
const drawn = (route: string) => {
  const text = render(<RouteCardRows model={card(route).model} reportRef={createRef()} />).container.textContent!;
  return text.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
};

describe('a card with no destinations draws every line it has (CIV-7056)', () => {
  it('keeps both start times on MiWay 101', () => {
    expect(drawn('101')).toMatch(/Westbound.*every 20 min.*from 8:01 AM.*Eastbound.*every 21 min.*from 8 AM/);
  });

  it('keeps a figure and an "Irregular" beside each other, whichever direction comes first', () => {
    const { model, current } = card('109');
    const kept = (groups: typeof model.groups) => directionsWithOwnLine(groups, current.directions, 'amPeak').map(g => g.dirId);
    const ids = model.groups.map(g => g.dirId);
    expect(ids).toHaveLength(2);
    expect(kept(model.groups)).toEqual(ids);
    expect(kept([...model.groups].reverse())).toEqual([...ids].reverse());
  });

  it('leaves no heading empty on MiWay 109', () => {
    expect(drawn('109')).toMatch(/Westbound.*Irregular.*Eastbound.*every 25 min.*from 7:27 AM/);
  });
});
