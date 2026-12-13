import { useEffect, useRef } from 'react';
import { type RouteModeFilterKey } from '../../utils/routeModeFilters';
import type { AgencyHistory } from './types';

export function useHistorySelectionReset({ selectedSlug, setSelectedSlug, selectedRouteShortName, setSelectedRouteShortName, setRouteQuery, setActiveFilter, setQuery, historyData, historyEntries, entryOf }: {
  selectedSlug: string | null;
  setSelectedSlug: (slug: string | null) => void;
  selectedRouteShortName: string | null;
  setSelectedRouteShortName: (route: string | null) => void;
  setRouteQuery: (q: string) => void;
  setActiveFilter: (key: RouteModeFilterKey | null) => void;
  setQuery: (q: string) => void;
  historyData: AgencyHistory[] | null;
  historyEntries: { agency: AgencyHistory }[];
  entryOf: Map<string, string>;
}) {
  // The route search and mode filter belong to one agency's list: they reset when the agency
  // changes or a route opens, as they did when the list kept them itself.
  const lastSelectionRef = useRef({ slug: selectedSlug, route: selectedRouteShortName });
  useEffect(() => {
    const last = lastSelectionRef.current;
    lastSelectionRef.current = { slug: selectedSlug, route: selectedRouteShortName };
    if (last.slug !== selectedSlug || (selectedRouteShortName && last.route !== selectedRouteShortName)) {
      setRouteQuery('');
      setActiveFilter(null);
      // The top bar held the last agency or route search; it starts empty for the new view.
      setQuery('');
    }
  }, [selectedSlug, selectedRouteShortName, setRouteQuery, setActiveFilter, setQuery]);

  // A linked agency that History doesn't have: fall back to the agency chooser.
  useEffect(() => {
    if (!historyData || !selectedSlug) return;
    // A feed's link opens its parent agency (CIV-1963); an unknown agency falls back to the chooser.
    const entry = entryOf.get(selectedSlug);
    if (entry && entry !== selectedSlug) { setSelectedSlug(entry); return; }
    if (!historyEntries.some(e => e.agency.slug === selectedSlug)) {
      setSelectedSlug(null);
      setSelectedRouteShortName(null);
    }
  }, [historyData, selectedSlug, entryOf, historyEntries, setSelectedSlug, setSelectedRouteShortName]);
}
