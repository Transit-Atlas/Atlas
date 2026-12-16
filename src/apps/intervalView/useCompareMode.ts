import { useState, useCallback, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { PERIOD_KEYS } from '../../hooks/useIntervalStats';
import type { TimePeriod, DayType } from '../../hooks/useIntervalStats';
import type * as maplibregl from 'maplibre-gl';
import { defaultCompareSide, type CompareSide } from '../../components/Interval/CompareControl';
import { linkCompareMaps } from '../../utils/compareMapSync';
import { modeFadeIn, useChangedSince, useMapDrawn, useReadyOrTimeout, useModeEasing, useModeEntering, useModeLeaving, useShownWhenDrawn, useShownWithCount } from '../../components/ModeTransition';
import { COMPARE_PATH, compareStepForPathChange } from '../../../shared/appGate';
import { DAY_TYPES, type DayType as DayTypeName } from '../../../shared/dayTypes';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { NOW_PERIOD, nowPeriodOrAll, useNowPeriod } from '../../utils/nowPeriod';
import { compareAddress, encodeCompareSideParams, parseCompareSideParams } from '../../../shared/shareUrlState';
import type { IntervalProps } from './intervalProps';

export function useCompareState({ searchParams, pathname, compareAvailable, day, period, maxHeadway }: {
  searchParams: URLSearchParams;
  pathname: string;
  compareAvailable: boolean;
  day: DayType;
  period: TimePeriod;
  maxHeadway: number;
}) {
  // Side B from a link's own settings; at /apps/compare without them, B starts from A's settings as the tab does.
  const compareSideFromLink = (search: string | URLSearchParams, atComparePath: boolean): CompareSide | null => (
    parseCompareSideParams<DayTypeName, TimePeriod>(search, {
      days: DAY_TYPES,
      periods: PERIOD_KEYS as readonly TimePeriod[],
      // CIV-239: no All day; a Compare link without map B's time opens B on map A's.
      allPeriod: period,
      fallbackHeadway: maxHeadway,
    }) ?? (atComparePath ? defaultCompareSide({ day, period, maxHeadway }) : null)
  );
  const [compareSide, setCompareSide] = useState<CompareSide | null>(() => (
    compareAvailable ? compareSideFromLink(searchParams, pathname === COMPARE_PATH) : null
  ));
  const compareActive = compareAvailable && compareSide != null;
  const [compareLinked, setCompareLinked] = useState(true);
  // Switching to another app (History, Live, Fares...) leaves compare in the same step, so coming
  // back lands on the normal single map rather than reopening the split. Done during render (the
  // React "adjust state when a prop changes" pattern) so no frame shows a stale split.
  const [compareWasAvailable, setCompareWasAvailable] = useState(compareAvailable);
  if (compareWasAvailable !== compareAvailable) {
    setCompareWasAvailable(compareAvailable);
    if (!compareAvailable && compareSide != null) setCompareSide(null);
    if (!compareAvailable) setCompareLinked(true);
  }
  // Back and forward between the map and /apps/compare turn Compare on and off with the address. Done during
  // render like the block above, so the link sync below never writes a stale side B into the new address.
  const [comparePathSeen, setComparePathSeen] = useState(pathname);
  if (comparePathSeen !== pathname) {
    setComparePathSeen(pathname);
    const step = compareStepForPathChange(comparePathSeen, pathname, compareActive);
    if (step === 'start' && compareAvailable) {
      setCompareLinked(true);
      // The address bar, not the router: side B's settings are written outside the router (syncUrlParams).
      setCompareSide(compareSideFromLink(window.location.search, true));
    } else if (step === 'exit') {
      setCompareLinked(true);
      setCompareSide(null);
    }
  }
  return { compareSide, setCompareSide, compareActive, compareLinked, setCompareLinked };
}

export function useCompareSides({ day, period, periodFollowsNow = false, maxHeadway, compareSide, nowTimezone }: {
  day: DayType;
  period: TimePeriod;
  /** CIV-4422: map A's Time is on Now. */
  periodFollowsNow?: boolean;
  maxHeadway: number;
  compareSide: CompareSide | null;
  /** The shared Now clock's zone (nowTimezone in Interval): side B on Now reads it, never the viewer's clock; 'all' with none. */
  nowTimezone?: string | null;
}) {
  const compareA: CompareSide = useMemo(() => ({ day, period, maxHeadway, followsNow: periodFollowsNow }), [day, period, maxHeadway, periodFollowsNow]);
  // CIV-4422: side B on Now reads the period it is now, kept current as the clock moves (the map's own helper).
  const periodBSetting = compareSide?.followsNow ? NOW_PERIOD : compareSide?.period ?? period;
  const periodBClock = useNowPeriod(periodBSetting, nowTimezone);
  const periodB = nowPeriodOrAll(periodBSetting, nowTimezone, periodBClock);
  const compareB = useMemo(() => (
    compareSide?.followsNow ? { ...compareSide, period: periodB } : compareSide ?? compareA
  ), [compareSide, periodB, compareA]);
  return { compareA, compareB };
}

export function useCompareView({ compareActive, compareLinked, setCompareLinked, compareSide, setCompareSide, compareA, compareB, mapA, mapB, onCompareActiveChange, navigate }: {
  compareActive: boolean;
  compareLinked: boolean;
  setCompareLinked: (linked: boolean) => void;
  compareSide: CompareSide | null;
  setCompareSide: (side: CompareSide | null) => void;
  compareA: CompareSide;
  compareB: CompareSide;
  mapA: maplibregl.Map | null;
  mapB: maplibregl.Map | null;
  onCompareActiveChange: IntervalProps['onCompareActiveChange'];
  navigate: ReturnType<typeof useNavigate>;
}) {
  useEffect(() => {
    syncUrlParams(encodeCompareSideParams(compareActive ? compareSide : null));
  }, [compareActive, compareSide]);

  useEffect(() => {
    if (!compareActive || !compareLinked || !mapA || !mapB) return;
    return linkCompareMaps(mapA, mapB);
  }, [compareActive, compareLinked, mapA, mapB]);

  useEffect(() => { onCompareActiveChange?.(compareActive); }, [compareActive, onCompareActiveChange]);

  // CIV-1567 (beta): map B fades in once it has drawn instead of sitting blank, and each map's label changes
  // when its map has redrawn, not before.
  const compareTransitions = compareActive;
  // The first frame of Compare: map B's half starts at zero width and its controls transparent, then ease in.
  const compareEntering = useModeEntering(compareActive, true);
  const compareEasing = useModeEasing(compareActive, true, compareEntering);
  // CIV-1567: closing Compare runs the split's slide backwards.
  const compareLeaving = useModeLeaving(compareActive, true);
  const compareFadeIn = modeFadeIn(compareTransitions, compareEntering);
  const compareBDrawn = useMapDrawn(mapB, compareTransitions);
  const compareLabelA = useShownWhenDrawn(compareA, mapA, compareTransitions);
  const compareLabelB = useShownWhenDrawn(compareB, mapB, compareTransitions);

  // Turning Compare on or off from the map moves the address between the map's path and /apps/compare (a new
  // history entry, so Back undoes it).
  const startCompare = useCallback(() => {
    setCompareLinked(true);
    setCompareSide(defaultCompareSide(compareA));
    const to = compareAddress(window.location.pathname, window.location.search, true);
    if (to) navigate(to);
  }, [compareA, navigate, setCompareLinked, setCompareSide]);
  const exitCompare = useCallback(() => {
    setCompareLinked(true);
    setCompareSide(null);
    const to = compareAddress(window.location.pathname, window.location.search, false);
    if (to) navigate(to);
  }, [navigate, setCompareLinked, setCompareSide]);
  // An old map link carrying side B's settings opens Compare; its address becomes /apps/compare in place.
  useEffect(() => {
    if (!compareActive) return;
    const to = compareAddress(window.location.pathname, window.location.search, true);
    if (to) navigate(to, { replace: true });
  // Only the address the page opened on.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Side labels: how many routes each map draws in view. Counted from what is on screen, the same
  // way as the route-count badge.
  const [renderedA, setRenderedA] = useState<Set<string> | null>(null);
  const [renderedB, setRenderedB] = useState<Set<string> | null>(null);
  // Each side's route count, once both maps have reported. A count is a new object only when its own map reports, so
  // (CIV-1567, beta) each label can wait for its own map's count and change in the same frame as it.
  const bothReported = compareActive && renderedA != null && renderedB != null;
  // On beta side A's count stands on its own, so A's label need not wait for map B.
  const countA = useMemo(() => ((compareTransitions ? compareActive : bothReported) && renderedA ? { total: renderedA.size } : null), [compareTransitions, compareActive, bothReported, renderedA]);
  const countB = useMemo(() => (bothReported && renderedB ? { total: renderedB.size } : null), [bothReported, renderedB]);
  const [shownLabelA, shownCountA] = useShownWithCount(compareLabelA, countA, compareTransitions);
  const [shownLabelB, shownCountB] = useShownWithCount(compareLabelB, countB, compareTransitions);
  // Each side's label waits for its route count and fades in with it, rather than showing first and widening when
  // the count arrives (4 s at most). Map A is already drawn, so its label comes in as the split finishes: with the
  // count map A reports at its new half width (the one before the split counted the whole screen).
  const countAAfterSplit = useChangedSince(countA, compareTransitions && compareActive && !compareEasing);
  const compareSideAShown = useReadyOrTimeout(shownCountA != null && countAAfterSplit, compareActive, compareTransitions);
  const compareSideBShown = useReadyOrTimeout(shownCountB != null, compareActive, compareTransitions);
  return {
    compareTransitions, compareEntering, compareEasing, compareLeaving, compareFadeIn, compareBDrawn,
    startCompare, exitCompare, setRenderedA, setRenderedB,
    shownLabelA, shownCountA, shownLabelB, shownCountB, compareSideAShown, compareSideBShown,
  };
}
