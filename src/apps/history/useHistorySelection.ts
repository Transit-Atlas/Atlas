import { useState, useRef, useLayoutEffect } from 'react';
import { type RouteModeFilterKey } from '../../utils/routeModeFilters';
import { parseHistoryUrlState, type HistoryUrlState } from '../../../shared/shareUrlState';

export function useHistorySelection({ active, initialAgencySlug, inViewAgencySlugs }: {
  active: boolean;
  initialAgencySlug?: string | null;
  inViewAgencySlugs?: readonly string[];
}) {
  // Applies initialAgencySlug (the currently map-selected agency) once per
  // History session, not every time selectedSlug clears -- otherwise a user
  // typing a new search gets raced back to whatever agency the map still
  // has selected, since that prop doesn't change just because the user typed.
  const appliedInitialSlugRef = useRef(false);
  // Shared links: History's view is read from the URL when it opens (here on mount, and below on each later opening).
  const [urlState] = useState<HistoryUrlState | null>(() => (
    active && typeof window !== 'undefined' ? parseHistoryUrlState(window.location.search) : null
  ));
  const [selectedSlug, setSelectedSlug] = useState<string | null>(() => urlState?.agency ?? null);
  const [selectedRouteShortName, setSelectedRouteShortName] = useState<string | null>(() => urlState?.route ?? null);
  const [selectedYear, setSelectedYear] = useState<number>(0);
  // A linked year waits for the agency's years to load; it applies once if that year exists.
  const pendingUrlYearRef = useRef<number>(urlState?.year ?? 0);
  const [regionFilter, setRegionFilter] = useState<Set<string>>(() => new Set(urlState?.regions ?? []));
  const [routeQuery, setRouteQuery] = useState(() => urlState?.routeQuery ?? '');
  const [activeFilter, setActiveFilter] = useState<RouteModeFilterKey | null>(() => (urlState?.routeMode as RouteModeFilterKey | null) ?? null);
  // The city to open on and the agencies in view are read once, as History opens: panning the map
  // while browsing History must not jump to another agency or reorder the list (#1012).
  const openOnSlugRef = useRef<string | null>(active ? initialAgencySlug ?? null : null);
  const [openInView, setOpenInView] = useState<ReadonlySet<string>>(() => new Set(active ? inViewAgencySlugs ?? [] : []));
  // History stays mounted across modes (#888), so each time it opens it re-reads the URL and
  // starts fresh, as the old remount did.
  const wasActiveRef = useRef(active);
  useLayoutEffect(() => {
    if (active && !wasActiveRef.current) {
      const fresh = typeof window !== 'undefined' ? parseHistoryUrlState(window.location.search) : null;
      setSelectedSlug(fresh?.agency ?? null);
      setSelectedRouteShortName(fresh?.route ?? null);
      setSelectedYear(0);
      pendingUrlYearRef.current = fresh?.year ?? 0;
      setRegionFilter(new Set(fresh?.regions ?? []));
      setRouteQuery(fresh?.routeQuery ?? '');
      setActiveFilter((fresh?.routeMode as RouteModeFilterKey | null) ?? null);
      openOnSlugRef.current = initialAgencySlug ?? null;
      setOpenInView(new Set(inViewAgencySlugs ?? []));
    }
    wasActiveRef.current = active;
    // Only the opening moment matters; later changes to these props are ignored on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  return { appliedInitialSlugRef, selectedSlug, setSelectedSlug, selectedRouteShortName, setSelectedRouteShortName, selectedYear, setSelectedYear, pendingUrlYearRef, regionFilter, setRegionFilter, routeQuery, setRouteQuery, activeFilter, setActiveFilter, openOnSlugRef, openInView };
}
