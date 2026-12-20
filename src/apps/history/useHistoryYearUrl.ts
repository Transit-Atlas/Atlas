import React, { useEffect, useMemo, useRef } from 'react';
import { type RouteModeFilterKey } from '../../utils/routeModeFilters';
import { yearsAvailable } from '../../../shared/historyV2Reader';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { encodeHistoryUrlState } from '../../../shared/shareUrlState';
import type { OpenAgencyState } from './useOpenAgency';
import type { AgencyHistory } from './types';

export function useHistoryYearUrl({ active, historyData, openAgency, openAgencyHistory, selectedSlug, selectedRouteShortName, selectedYear, setSelectedYear, pendingUrlYearRef, regionFilter, routeQuery, activeFilter }: {
  active: boolean;
  historyData: AgencyHistory[] | null;
  openAgency: OpenAgencyState | null;
  openAgencyHistory: AgencyHistory | null;
  selectedSlug: string | null;
  selectedRouteShortName: string | null;
  selectedYear: number;
  setSelectedYear: (year: number) => void;
  pendingUrlYearRef: React.MutableRefObject<number>;
  regionFilter: Set<string>;
  routeQuery: string;
  activeFilter: RouteModeFilterKey | null;
}) {
  // Slider stops: the years with a snapshot (yearsAvailable); the latest is the default stop.
  const availableYears = useMemo(() => (openAgencyHistory ? yearsAvailable(openAgencyHistory) : []), [openAgencyHistory]);

  // CIV-6393 (#1940): the agency and years the year was last placed for. The effect also runs when the history index or
  // the open agency's file object changes (its shapes arriving); the same agency's same years must keep the year placed,
  // or a linked ?year= was replaced by the newest year a moment after it applied.
  const placedForRef = useRef<{ slug: string; years: number[] } | null>(null);
  useEffect(() => {
    if (selectedSlug && availableYears.length > 0) {
      const placed = placedForRef.current;
      if (placed && placed.slug === selectedSlug && placed.years === availableYears && pendingUrlYearRef.current === 0
        && availableYears.includes(selectedYear)) return;
      placedForRef.current = { slug: selectedSlug, years: availableYears };
      const linkedYear = pendingUrlYearRef.current;
      pendingUrlYearRef.current = 0;
      setSelectedYear(availableYears.includes(linkedYear) ? linkedYear : availableYears[availableYears.length - 1]);
    } else {
      placedForRef.current = null;
      // Once the data is in (and the open agency has loaded or failed), a linked year that never
      // matched is dropped.
      const agencyResolved = !selectedSlug || openAgency?.slug === selectedSlug;
      if (historyData !== null && agencyResolved) pendingUrlYearRef.current = 0;
      setSelectedYear(0);
    }
  }, [selectedSlug, availableYears, historyData, openAgency, pendingUrlYearRef, setSelectedYear, selectedYear]);

  // Keep the URL in step so the page link reproduces this view. Waits for the data so the
  // linked values (and the default year, the newest one) are known before anything is rewritten.
  const latestYear = availableYears.length ? availableYears[availableYears.length - 1] : 0;
  const regionList = useMemo(() => [...regionFilter].sort(), [regionFilter]);
  useEffect(() => {
    if (!active || historyData === null) return;
    syncUrlParams(encodeHistoryUrlState({
      agency: selectedSlug,
      route: selectedRouteShortName,
      year: pendingUrlYearRef.current || selectedYear,
      regions: regionList,
      routeQuery,
      routeMode: activeFilter,
    }, latestYear));
  }, [active, historyData, selectedSlug, selectedRouteShortName, selectedYear, latestYear, regionList, routeQuery, activeFilter, pendingUrlYearRef]);
  return availableYears;
}
