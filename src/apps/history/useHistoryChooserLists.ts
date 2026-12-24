import { useEffect, useMemo } from 'react';
import { compareAgencyName, compareRegion } from '../../utils/sortCompare';
import { inViewFirst } from '../../utils/historyOpen';
import type { AgencyHistory } from './types';
import { searchFinds } from '../../../shared/searchFold';

export function useHistoryChooserLists({ query, historyAgencies, catalogBySlug, regionFilter, setRegionFilter, historyData, openInView }: {
  query: string;
  historyAgencies: AgencyHistory[];
  /** The catalog's entries: an agency is found by its full name too (CIV-6268). */
  catalogBySlug: ReadonlyMap<string, { fullNames?: string[] }>;
  regionFilter: Set<string>;
  setRegionFilter: (regions: Set<string>) => void;
  historyData: AgencyHistory[] | null;
  openInView: ReadonlySet<string>;
}) {
  const filtered = useMemo(() => {
    return historyAgencies
      .filter(a => searchFinds(query, [a.name, a.region, ...(catalogBySlug.get(a.slug)?.fullNames ?? [])]))
      .filter(a => regionFilter.size === 0 || regionFilter.has(a.region || 'Other'));
  }, [query, historyAgencies, catalogBySlug, regionFilter]);

  const historyRegions = useMemo(() => {
    const regions = new Set(historyAgencies.map(a => a.region || 'Other'));
    return [...regions].sort(compareRegion);
  }, [historyAgencies]);

  useEffect(() => {
    // Regions are only known once the data loads; a linked filter must not be emptied before then.
    if (regionFilter.size === 0 || historyData === null) return;
    const next = new Set([...regionFilter].filter(region => historyRegions.includes(region)));
    if (next.size !== regionFilter.size) setRegionFilter(next);
  }, [historyRegions, regionFilter, historyData, setRegionFilter]);

  /** Match the main agency browser: region sections, then alphabetical agencies. */
  const agenciesByRegion = useMemo(() => {
    const map = new Map<string, AgencyHistory[]>();
    for (const agency of filtered) {
      const region = agency.region || 'Other';
      if (!map.has(region)) map.set(region, []);
      map.get(region)!.push(agency);
    }
    for (const agencies of map.values()) {
      agencies.sort((a, b) => compareAgencyName(a.name, b.name) || a.slug.localeCompare(b.slug));
    }
    return inViewFirst([...map.entries()].sort(([a], [b]) => compareRegion(a, b)), openInView);
  }, [filtered, openInView]);
  return { historyRegions, agenciesByRegion };
}
