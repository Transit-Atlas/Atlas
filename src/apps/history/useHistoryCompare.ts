import { useEffect, useState } from 'react';
import { useHistoryMapOverlay } from '../../context/HistoryMapOverlay';
import { HISTORY_COMPARE_TRIAL } from '../../../shared/historyCompareTrial';
import { yearReadOlderWay } from '../../../shared/historyV2Reader';
import type { HistoryView } from '../../../shared/historyYearMap';
import type { AgencyHistory } from './types';
import type { useOpenAgency } from './useOpenAgency';
import { useHistoryMapOverlaySync } from './useHistoryMapOverlaySync';

/**
 * CIV-4921 (dev-only, `?historyCompare=1`): History Compare. Map A keeps History's year; map B, Compare's second half,
 * draws side B's year through the same overlay sync, and each half gets History's own scrubber (CompareMapPanes).
 * Side B opens on the agency's first year. Returns whether it is on, so History hides its single scrubber.
 */
export function useHistoryCompare({ active, pickedRef, openAgencyHistory, openAgencyShapes, selectedRouteShortName, selectedYear, setSelectedYear, availableYears, view, membersOf, darkMap = false }: {
  active: boolean;
  pickedRef: { readonly current: boolean };
  openAgencyHistory: AgencyHistory | null;
  openAgencyShapes: ReturnType<typeof useOpenAgency>['openAgencyShapes'];
  selectedRouteShortName: string | null;
  selectedYear: number;
  setSelectedYear: (year: number) => void;
  availableYears: number[];
  view: HistoryView;
  membersOf: Map<string, string[]>;
  darkMap?: boolean;
}): boolean {
  const { setOverlayB, setHistoryCompare } = useHistoryMapOverlay();
  const on = HISTORY_COMPARE_TRIAL && active && openAgencyHistory != null && availableYears.length > 1;
  const [yearB, setYearB] = useState(0);
  const shownB = on ? (availableYears.includes(yearB) ? yearB : availableYears[0]) : 0;
  useHistoryMapOverlaySync({ pickedRef, active: on, openAgencyHistory, openAgencyShapes, selectedRouteShortName, setOverlay: setOverlayB, selectedYear: shownB, view, membersOf, darkMap });
  useEffect(() => {
    if (!on || !openAgencyHistory) { setHistoryCompare(null); return; }
    // A pick across the older-read line (CIV-4851) labels the side read the older way.
    const olderA = selectedYear > 0 && yearReadOlderWay(openAgencyHistory, selectedYear);
    const olderB = yearReadOlderWay(openAgencyHistory, shownB);
    setHistoryCompare({ availableYears, yearA: selectedYear, yearB: shownB, setYearA: setSelectedYear, setYearB, olderReadA: olderA && !olderB, olderReadB: olderB && !olderA });
  }, [on, openAgencyHistory, availableYears, selectedYear, shownB, setSelectedYear, setHistoryCompare]);
  useEffect(() => () => setHistoryCompare(null), [setHistoryCompare]);
  return on;
}
