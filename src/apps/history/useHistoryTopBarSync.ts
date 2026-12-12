import { useEffect, useMemo, useRef } from 'react';
import { agencyNames } from '../../../shared/agencyName';
import { agencyHasWeekendValues } from '../../../shared/historyYearMap';
import type { AgencyHistory } from './types';

export function useHistoryTopBarSync({ active, query, setQuery, selectedSlug, setSelectedSlug, setSelectedRouteShortName, routeQuery, setRouteQuery, historyData, historyEntries, onOpenAgencyChange, onOpenAgencyWeekendChange }: {
  active: boolean;
  query: string;
  setQuery: (q: string) => void;
  selectedSlug: string | null;
  setSelectedSlug: (slug: string | null) => void;
  setSelectedRouteShortName: (route: string | null) => void;
  routeQuery: string;
  setRouteQuery: (q: string) => void;
  historyData: AgencyHistory[] | null;
  historyEntries: { agency: AgencyHistory }[];
  onOpenAgencyChange?: (name: string | null) => void;
  onOpenAgencyWeekendChange?: (hasWeekend: boolean | null) => void;
}) {
  // The top search bar searches agencies on the chooser and the open agency's routes once one is
  // open (#1015). On the chooser a new search clears the selection, as before. Compared with the last
  // value (not skipped once) so a linked selection survives mount, including StrictMode's repeated effects.
  const lastQueryRef = useRef(query);
  useEffect(() => {
    if (lastQueryRef.current === query) return;
    lastQueryRef.current = query;
    if (selectedSlug) {
      setRouteQuery(query);
      return;
    }
    setSelectedSlug(null);
    setSelectedRouteShortName(null);
    // Only the query decides; the selection is read as it stands when the text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  // A linked route search fills the top bar when History opens on that agency.
  const appliedUrlRouteQueryRef = useRef(false);
  useEffect(() => {
    if (!active) { appliedUrlRouteQueryRef.current = false; return; }
    if (appliedUrlRouteQueryRef.current || !selectedSlug || !routeQuery) return;
    appliedUrlRouteQueryRef.current = true;
    if (query !== routeQuery) setQuery(routeQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, selectedSlug]);
  const openAgencyName = useMemo(() => {
    if (!active || !selectedSlug) return null;
    const agency = historyEntries.find(e => e.agency.slug === selectedSlug)?.agency;
    return agency ? agencyNames(agency.name).name : null;
  }, [active, selectedSlug, historyEntries]);
  useEffect(() => { onOpenAgencyChange?.(openAgencyName); }, [openAgencyName, onOpenAgencyChange]);
  // CIV-1646: decided from the config already loaded (each agency entry carries its v2 snapshots), no extra fetch.
  const openAgencyHasWeekend = useMemo(() => {
    if (!active || !selectedSlug) return null;
    const agency = historyData?.find(a => a.slug === selectedSlug);
    return agency ? agencyHasWeekendValues(agency) : null;
  }, [active, selectedSlug, historyData]);
  useEffect(() => { onOpenAgencyWeekendChange?.(openAgencyHasWeekend); }, [openAgencyHasWeekend, onOpenAgencyWeekendChange]);
}
