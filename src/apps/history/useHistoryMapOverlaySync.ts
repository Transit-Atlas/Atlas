import { useEffect } from 'react';
import { useHistoryMapOverlay } from '../../context/HistoryMapOverlay';
import { useColorMode } from '../../hooks/useColorMode';
import { yearsAvailable } from '../../../shared/historyV2Reader';
import { historyYearRoutes, type HistoryView } from '../../../shared/historyYearMap';
import type { useOpenAgency } from './useOpenAgency';
import type { AgencyHistory } from './types';

export function useHistoryMapOverlaySync({ pickedRef, active, openAgencyHistory, openAgencyShapes, selectedRouteShortName, setOverlay, selectedYear, view, membersOf, darkMap = false }: {
  active: boolean;
  /** CIV-4911: set when the user picked the agency or route in History (History.tsx); otherwise the overlay is History's opening. */
  pickedRef: { readonly current: boolean };
  openAgencyHistory: AgencyHistory | null;
  openAgencyShapes: ReturnType<typeof useOpenAgency>['openAgencyShapes'];
  selectedRouteShortName: string | null;
  setOverlay: ReturnType<typeof useHistoryMapOverlay>['setOverlay'];
  selectedYear: number;
  view: HistoryView;
  membersOf: Map<string, string[]>;
  /** CIV-6343: the map is dark, so the year's lines take the dark map's colours. */
  darkMap?: boolean;
}) {
  // The map draws the selected year's routes (routesForYear: on older data, a route's last number carries into years it
  // didn't change, #1591),
  // coloured by that year's value on History's day (historyYearRoutes; Weekday unless the day picker says otherwise).
  const historyColorMode = useColorMode();
  useEffect(() => {
    if (!active) { setOverlay(null); return; }
    const agency = openAgencyHistory;
    if (!agency) { setOverlay(null); return; }
    const latestYear = yearsAvailable(agency).at(-1);
    const yearRoutes = selectedYear > 0 ? historyYearRoutes(agency, selectedYear, historyColorMode, view, openAgencyShapes, latestYear, darkMap) : [];
    setOverlay({
      slug: agency.slug,
      slugs: membersOf.get(agency.slug) ?? [agency.slug],
      routeShortName: selectedRouteShortName ?? '',
      agencyCenter: agency.center,
      routeGeometry: yearRoutes.find(r => r.routeShortName === selectedRouteShortName)?.coordinates,
      selectedYear: selectedYear > 0 ? selectedYear : undefined,
      yearRoutes,
      day: view.day,
      pastYear: selectedYear > 0 && latestYear != null && selectedYear < latestYear,
      opening: !pickedRef.current,
    });
  }, [active, openAgencyHistory, openAgencyShapes, selectedRouteShortName, setOverlay, selectedYear, historyColorMode, view, membersOf, pickedRef, darkMap]);
}
