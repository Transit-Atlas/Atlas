import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../../../../shared/routeCardDirectionGroups';
import { buildCurrentRoute } from '../../../../shared/routeCardRoute';
import { buildRouteCardModel } from '../../../../shared/routeCardRows';
import { routePartMeetsFilter } from '../../../../shared/routeCardTrunk';
import { SHARED_STRETCH_LABEL } from '../../../../shared/noticeCopy';
import { buildRouteFacts } from '../../../../shared/routeFacts';
import type { ShapeProperties, TimePeriod } from '../../../../shared/cardTypes';
import { buildSharedHoverSegments } from '../../../utils/sharedHoverSegments';
import { RouteCardHeadway } from '../panels/RouteCardHeadway';

// CIV-6758: under the 15-minute filter, OC Transpo 161's "Shared stretch, every 30 min" stayed at full strength beside dimmed
// destinations. The row dims with them, unless the map still draws that stretch alone (CIV-82).
function card(file: string, period: TimePeriod) {
  const fc = JSON.parse(readFileSync(resolve(__dirname, '../../../utils/__tests__/fixtures', file), 'utf8')) as GeoJSON.FeatureCollection;
  const first = fc.features[0].properties as unknown as ShapeProperties;
  const slug = first.agencySlug ?? 'agency';
  const route = buildCurrentRoute(buildRouteFacts(first, slug).key, { [slug]: fc }, first.day as never, period)!;
  return { slug, route, features: fc.features, groups: buildDirectionGroups(route, period) };
}
const groupsAt = (c: ReturnType<typeof card>, period: TimePeriod, maxHeadway: number) => buildRouteCardModel({
  directions: c.route.directions, routeShortName: c.route.routeShortName, routeLongName: c.route.routeLongName,
  directionGroups: c.groups, agencyFeatures: c.features, period, maxHeadway, nightView: false, stableColors: false, hideSpan: false,
}).groups.filter(g => g.shared);
const rowsDim = (g: ReturnType<typeof groupsAt>[number]) => g.rows.map(r => r.display(null).value.dimmed);

describe('the Shared stretch row under the frequency filter (CIV-6758)', () => {
  it('dims with its destinations where the map draws none of the stretch', () => {
    const c = card('octranspo-40-weekday.json', 'pmPeak');
    const groups = groupsAt(c, 'pmPeak', 10);
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) {
      expect(rowsDim(g)).toEqual(g.rows.map(() => true));
      expect(g.shared!.dimmed).toBe(true);
    }
    for (const g of groupsAt(c, 'pmPeak', Infinity)) expect(g.shared!.dimmed).toBeUndefined();
  });

  it('stays at full strength where the stretch meets the filter though its route misses it', () => {
    // Metro Transit 54, weekday evening: the branches run every 15 together, but the route misses the 15 filter (CIV-6137).
    const c = card('metro-transit-54-weekday-civ6137.json', 'evening');
    const [g] = groupsAt(c, 'evening', 15);
    expect(routePartMeetsFilter(c.features, c.route.directions, 'evening', 15)).toContain(g.dirId);
    expect(rowsDim(g)).toEqual(g.rows.map(() => true));
    expect(g.shared!.dimmed).toBeUndefined();
  });

  // CIV-6800: hovering TransLink 320's dimmed Shared stretch row drew the stretch the filter hides.
  it('draws the stretch on hover only while the row is not dimmed', () => {
    const c = card('octranspo-40-weekday.json', 'pmPeak');
    const key = buildRouteFacts(c.features[0].properties as never, c.slug).key;
    const drawn = (maxHeadway: number) => groupsAt(c, 'pmPeak', maxHeadway).map(g =>
      buildSharedHoverSegments({ [c.slug]: { type: 'FeatureCollection', features: c.features } } as never, key, g.shared!.hover, 'Weekday').length > 0);
    expect(drawn(Infinity)).toContain(true);
    expect(drawn(10)).not.toContain(true);
  });

  it('is drawn dimmed on the card', () => {
    const c = card('octranspo-40-weekday.json', 'pmPeak');
    const draw = (maxHeadway: number) => render(
      <RouteCardHeadway
        currentRoute={c.route as never} agencyFeatures={c.features} routeSlug={c.slug} routeAgency={undefined}
        setSelectedAgencySlug={undefined} setSelectedRoute={() => {}} maxHeadway={maxHeadway} period="pmPeak" setPeriod={() => {}}
        directionGroups={c.groups as never} hideSpan={false} routeIsStale={false} selectedRouteOutOfFilter={maxHeadway !== Infinity}
        expDateStr="" hoveredBranch={null} setHoveredBranch={() => {}}
      />,
    );
    const faded = () => screen.getAllByText(SHARED_STRETCH_LABEL).map(el => el.closest('[class*="opacity-35"]') != null);
    const { unmount } = draw(10);
    expect(faded()).toContain(true);
    unmount();
    draw(Infinity);
    expect(faded()).not.toContain(true);
  });
});
