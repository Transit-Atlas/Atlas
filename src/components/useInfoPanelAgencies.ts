import { useEffect, useMemo, useState } from 'react';
import type { Agency } from '../App';
import { agencyGroupName, groupAgencies, groupHome } from '../../shared/agencyGroups';
import { LIVE_AGENCY_SLUGS } from '../../shared/livePollingConfig';
import { agencyQualifiesForHistory, agencyQualifiesForHistoryExplore } from '../../shared/historyEligibility';
import { isAgencyFeedExpired } from '../../shared/feedAvailability';
import { HISTORY_TAG, LIVE_TAG } from '../../shared/noticeCopy';
import { compareAgencyName, compareRegion } from '../utils/sortCompare';
import { agencyMatchesQuery } from '../utils/agencySearch';
import { loadHistoryConfig } from '../utils/historyConfig';
import type { AgencyListFilter, HistoryAgencySummary } from './infoPanelTypes';

/** The About panel's agency list: Live and History membership, the search and filters, and the rows by region. */
export function useInfoPanelAgencies(agencies: Agency[], open: boolean, features: { live: boolean; history: boolean; outdatedFilter: boolean }) {
  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState<Set<string>>(() => new Set());
  const [agencyFeatureFilters, setAgencyFeatureFilters] = useState<Set<AgencyListFilter>>(() => new Set());
  const [historyAgencies, setHistoryAgencies] = useState<HistoryAgencySummary[] | null>(null);

  useEffect(() => {
    if (!features.history || historyAgencies || !open) return;
    // The one shared fetch History itself uses (CIV-2976 D11): fetched once, an HTTP error is a failure.
    loadHistoryConfig()
      .then((d: HistoryAgencySummary[]) => setHistoryAgencies(d))
      .catch(() => setHistoryAgencies([]));
  }, [historyAgencies, open, features.history]);

  // CIV-1691: the agencies with live buses, from the one list in livePollingConfig.
  const liveBySlug = useMemo(() => new Set(LIVE_AGENCY_SLUGS), []);

  const historyBySlug = useMemo(() => {
    const map = new Map<string, HistoryAgencySummary>();
    for (const a of historyAgencies ?? []) {
      if (agencyQualifiesForHistory(a as any)) map.set(a.slug, a);
    }
    return map;
  }, [historyAgencies]);

  const totalHistoryExploreAgencies = useMemo(
    () => (historyAgencies ?? []).filter(a => agencyQualifiesForHistoryExplore(a as any)).length,
    [historyAgencies],
  );

  const regionsInScope = useMemo(() => {
    const seen = new Set<string>();
    for (const a of agencies) {
      if (agencyFeatureFilters.size > 0 && ![...agencyFeatureFilters].some(filter =>
        (filter === 'live' && liveBySlug.has(a.slug))
        || (filter === 'history' && historyBySlug.has(a.slug))
        || (filter === 'outdated' && isAgencyFeedExpired(a))
      )) continue;
      seen.add(a.region ?? 'Other');
    }
    return [...seen].sort(compareRegion);
  }, [agencies, agencyFeatureFilters, liveBySlug, historyBySlug]);

  useEffect(() => {
    if (regionFilter.size === 0) return;
    const next = new Set([...regionFilter].filter(r => regionsInScope.includes(r)));
    if (next.size !== regionFilter.size) setRegionFilter(next);
  }, [regionFilter, regionsInScope]);

  const filtered = useMemo(() => {
    return agencies.filter(a => {
      if (agencyFeatureFilters.size > 0 && ![...agencyFeatureFilters].some(filter =>
        (filter === 'live' && liveBySlug.has(a.slug))
        || (filter === 'history' && historyBySlug.has(a.slug))
        || (filter === 'outdated' && isAgencyFeedExpired(a))
      )) return false;
      if (regionFilter.size > 0 && !regionFilter.has(a.region ?? 'Other')) return false;
      return agencyMatchesQuery(a, query);
    });
  }, [agencies, query, regionFilter, agencyFeatureFilters, liveBySlug, historyBySlug]);

  const byRegion = useMemo(() => {
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one row under its name, opening its
    // home feed.
    const map = new Map<string, Array<Agency & { memberSlugs: string[] }>>();
    for (const g of groupAgencies(filtered)) {
      const home = groupHome(g);
      const a = { ...home, name: agencyGroupName(g, x => x.name), ...(g.parent ? { nameQualifier: undefined } : {}), memberSlugs: g.members.map(m => m.slug) };
      const r = a.region ?? 'Other';
      if (!map.has(r)) map.set(r, []);
      map.get(r)!.push(a);
    }
    // index.json is hand-ordered (Ontario first, etc.) — browse list should be alpha
    for (const list of map.values()) {
      list.sort((a, b) => compareAgencyName(a.name, b.name) || a.slug.localeCompare(b.slug));
    }
    return new Map([...map.entries()].sort(([a], [b]) => compareRegion(a, b)));
  }, [filtered]);

  const totalLiveAgencies = liveBySlug.size;
  const agencyFilterOptions: Array<[AgencyListFilter, string]> = [
    ['all', 'All'],
    ...(features.live ? [['live', LIVE_TAG] as [AgencyListFilter, string]] : []),
    ...(features.history ? [['history', HISTORY_TAG] as [AgencyListFilter, string]] : []),
    ...(features.outdatedFilter ? [['outdated', 'Outdated'] as [AgencyListFilter, string]] : []),
  ];

  return {
    query, setQuery, regionFilter, setRegionFilter, agencyFeatureFilters, setAgencyFeatureFilters,
    liveBySlug, historyBySlug, totalLiveAgencies, totalHistoryExploreAgencies, regionsInScope, byRegion, agencyFilterOptions,
  };
}

export type InfoPanelAgencies = ReturnType<typeof useInfoPanelAgencies>;
