import { describe, expect, it } from 'vitest';
import type { Agency } from '../../../App';
import type { HiddenRoute } from '../FilterPanel';
import { filterDegradedFeeds, filterHiddenRoutes, groupHiddenRoutesByAgency, hiddenRouteRegionList } from '../filterPanelLists';
import { feedQualityListItems, presentFeedQualityReason } from '../../../../shared/feedQuality';
import { OTHER_REGION_LABEL } from '../../../../shared/noticeCopy';
import { compareAgencyName, compareRegion, compareRouteNumber } from '../../../utils/sortCompare';

// CIV-4270: FilterPanel's useMemo bodies moved to filterPanelLists.ts. The old bodies, kept here word for word, must
// give exactly the same lists.
const old = {
  filtered(listRoutes: HiddenRoute[], hiddenRoutesQuery: string, hiddenRegionFilter: Set<string>) {
    const q = hiddenRoutesQuery.trim().toLowerCase();
    return listRoutes.filter(route => [
      route.routeShortName,
      route.routeLongName ?? '',
      route.agencyName,
      route.region ?? '',
    ].some(value => value.toLowerCase().includes(q))
      && (hiddenRegionFilter.size === 0 || hiddenRegionFilter.has(route.region ?? OTHER_REGION_LABEL)));
  },
  regions(listRoutes: HiddenRoute[]) {
    return [...new Set(listRoutes.map(route => route.region ?? OTHER_REGION_LABEL))].sort(compareRegion);
  },
  byAgency(filteredHiddenRoutes: HiddenRoute[]) {
    const grouped = new Map<string, { agencyName: string; routes: HiddenRoute[] }>();
    for (const route of filteredHiddenRoutes) {
      const group = grouped.get(route.agencySlug) ?? { agencyName: route.agencyName, routes: [] };
      group.routes.push(route);
      grouped.set(route.agencySlug, group);
    }
    return [...grouped.entries()]
      .sort(([aSlug, a], [bSlug, b]) => compareAgencyName(a.agencyName, b.agencyName) || aSlug.localeCompare(bSlug))
      .map(([agencySlug, group]) => [
        agencySlug,
        { ...group, routes: group.routes.sort((a, b) => compareRouteNumber(a.routeShortName, b.routeShortName, a.routeLongName, b.routeLongName)) },
      ] as const);
  },
  feeds(hiddenFeedAgencies: Agency[], degradedFeedsQuery: string) {
    const q = degradedFeedsQuery.trim().toLowerCase();
    return hiddenFeedAgencies
      .filter(agency => {
        if (!q) return true;
        const quality = agency.feedQuality!;
        return [agency.name, ...(agency.cities ?? []), agency.displayArea ?? '', quality.status, ...quality.reasons.map(presentFeedQualityReason), ...feedQualityListItems(quality.reasons)]
          .some(value => value.toLowerCase().includes(q));
      })
      .sort((a, b) => compareAgencyName(a.name, b.name) || a.slug.localeCompare(b.slug));
  },
};

const agencies = [['ttc', 'TTC'], ['go', 'GO Transit'], ['mi', 'MiWay'], ['the-bus', 'The Bus'], ['bus', 'Bus']] as const;
const regions = ['Ontario', 'Quebec', null, 'California', undefined];
const names = ['1', '10', '2', '501', '7A', '7', 'Blue', 'A', '100X', '35'];

function routes(): HiddenRoute[] {
  const out: HiddenRoute[] = [];
  let i = 0;
  for (const [slug, name] of agencies) for (const short of names) {
    out.push({ key: `${slug}:${short}:${i}`, agencySlug: slug, agencyName: name, region: regions[i % regions.length], routeShortName: short, routeLongName: i % 3 ? `${name} ${short} Line` : null });
    i++;
  }
  return out;
}

function feedAgencies(): Agency[] {
  return agencies.map(([slug, name], i) => ({
    slug, name, cities: i % 2 ? ['Toronto', 'Mississauga'] : undefined, displayArea: i % 3 ? 'Greater Toronto' : undefined,
    feedQuality: { status: i % 2 ? 'degraded' : 'unusable', reasons: i % 2 ? ['3 map lines were repaired — Atlas fixed unusual route geometry before displaying it.'] : ['Stale feed'] },
  })) as unknown as Agency[];
}

describe('filterPanelLists (CIV-4270)', () => {
  const queries = ['', ' ', 'ttc', '7', 'line', 'ONTARIO', 'other', 'zzz', 'bus', ' go '];
  const regionPicks = [new Set<string>(), new Set(['Ontario']), new Set([OTHER_REGION_LABEL]), new Set(['Quebec', 'California'])];

  it('filters, lists regions and groups exactly as the old hook bodies did', () => {
    for (const q of queries) for (const picked of regionPicks) {
      const before = old.filtered(routes(), q, picked);
      const after = filterHiddenRoutes(routes(), q, picked);
      expect(after).toEqual(before);
      expect(groupHiddenRoutesByAgency(after)).toEqual(old.byAgency(before));
    }
    expect(hiddenRouteRegionList(routes())).toEqual(old.regions(routes()));
    expect(hiddenRouteRegionList([])).toEqual(old.regions([]));
  });

  it('folds accents, hyphens and leading spaces', () => {
    const stmRoutes: HiddenRoute[] = [{ key: 'stm:50u:0', agencySlug: 'stm', agencyName: 'Société de transport de Montréal', region: 'Québec', routeShortName: '50 U', routeLongName: 'Église' }];
    expect(filterHiddenRoutes(stmRoutes, 'societe', new Set())).toEqual(stmRoutes);
    expect(filterHiddenRoutes(stmRoutes, ' 50-u', new Set())).toEqual(stmRoutes);
    expect(filterHiddenRoutes(stmRoutes, 'eglise', new Set())).toEqual(stmRoutes);
    expect(filterHiddenRoutes(stmRoutes, 'reseau', new Set())).toEqual([]);
  });

  it('filters degraded feeds exactly as the old hook body did', () => {
    for (const q of [...queries, 'degraded', 'unusable', 'repaired', 'stale', 'mississauga', 'greater']) {
      expect(filterDegradedFeeds(feedAgencies(), q)).toEqual(old.feeds(feedAgencies(), q));
    }
  });
});
