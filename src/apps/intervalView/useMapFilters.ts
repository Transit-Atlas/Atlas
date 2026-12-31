import React, { useState, useCallback, useEffect, useRef, type SetStateAction } from 'react';
import type { TimePeriod, DayType } from '../../hooks/useIntervalStats';
import { NOW_PERIOD, nowPeriodOrAll, useNowPeriod, type PeriodSetting } from '../../utils/nowPeriod';
import type { Agency } from '../../App';
import { ON_DEMAND_MODE } from '../../../shared/modes';
import { type CompareSide } from '../../components/Interval/CompareControl';
import { MAP_URL, currentSearch, linkUpdate, readUrlParam, urlParamPresent, urlParamUpdate } from '../../../shared/urlSchema';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { usePersistedFilterPref } from '../../hooks/usePersistedFilterPref';
import { DAY_PREF_KEY } from '../../utils/openingDay';
import { encodeCompareSideParams, encodeSelectionParams, encodeModesParam, isAgencyOff, parseAgencyUrlRule, parseModesParam, MODES_PARAM, settleAgencyUrlRule, shouldPersistAgencySelection, type AgencyUrlRule } from '../../../shared/shareUrlState';
import { getSavedView, urlView } from '../../utils/regionView';
import { DEFAULT_MAX_HEADWAY } from '../../../shared/rules/limits';
import { HEADWAY_PREF_KEY, AGENCY_PREF_STORAGE_KEY, readSavedAgenciesOff } from './intervalParts';

export function useMapFilters({ searchParams, keptMapLink, agencies, onDemandAllowed, nowTimezone }: {
  searchParams: URLSearchParams;
  /** The map's link kept over a reload in History (CIV-7210). */
  keptMapLink: string | null;
  /** The shared Now clock's zone (nowTimezone): the open agency's, else the centre's, else the nearest in view; null with no agency there, so Now never reads the viewer's clock. */
  nowTimezone?: string | null;
  agencies: Agency[];
  onDemandAllowed: boolean;
}) {
  const [maxHeadway, setMaxHeadway] = useState<number>(() => {
    const fromLink = readUrlParam(searchParams, MAP_URL.headway);
    if (fromLink != null) return fromLink;
    try { const v = Number(localStorage.getItem(HEADWAY_PREF_KEY)); if (v > 0) return v; } catch {}
    return DEFAULT_MAX_HEADWAY;
  });
  // Advanced Filter State
  //
  // `agencies` can still be loading (or growing incrementally as nearby agencies resolve) at
  // mount time. Reading the saved off-list against whatever's loaded *right now* used to lock
  // in a tiny selectedAgencies set on a slow load, then the write-back effect below would
  // persist "everything else" as off -- silently, with no user interaction (#428). Read the
  // saved off-list once into a ref instead of baking it into a lazy initializer, and use the
  // same ref to fold in any agencies that arrive after mount.
  const savedAgenciesOffRef = useRef<Set<string>>(readSavedAgenciesOff());
  // Shared-link selection (?agencies= / ?hide=, CIV-72). Overrides the stored off-list for
  // this visit only; the stored prefs are left alone until the viewer changes the selection.
  const agencyUrlRuleRef = useRef<AgencyUrlRule | null>(parseAgencyUrlRule(searchParams));
  const agencyUrlRuleSettledRef = useRef(false);
  const agencySelectionUserChangedRef = useRef(false);
  const agencyStartsOff = (slug: string, catalogSlugs: string[]) => {
    if (!agencyUrlRuleSettledRef.current && catalogSlugs.length > 0) {
      agencyUrlRuleSettledRef.current = true;
      agencyUrlRuleRef.current = settleAgencyUrlRule(agencyUrlRuleRef.current, catalogSlugs);
    }
    return isAgencyOff(slug, agencyUrlRuleRef.current, savedAgenciesOffRef.current);
  };
  const [selectedAgencies, setSelectedAgencies] = useState<Set<string>>(() => {
    const slugs = agencies.map(a => a.slug);
    return new Set(slugs.filter(slug => !agencyStartsOff(slug, slugs)));
  });
  const setSelectedAgenciesByUser = useCallback<React.Dispatch<React.SetStateAction<Set<string>>>>((value) => {
    agencySelectionUserChangedRef.current = true;
    setSelectedAgencies(value);
  }, []);
  // CIV-7897: a link that lists its agencies names the one its route has moved from; the one showing the route now joins them, in the address too.
  // The viewer's own saved choice of agencies is left alone, as for any link to a route they have off.
  const addAgencyToLink = useCallback((slug: string) => {
    if (!agencyUrlRuleRef.current || selectedAgencies.has(slug)) return;
    const next = new Set([...selectedAgencies, slug]);
    setSelectedAgencies(next);
    syncUrlParams(encodeSelectionParams(next, agencies.map(a => a.slug)));
  }, [agencies, selectedAgencies]);
  const knownAgencySlugsRef = useRef<Set<string>>(new Set(agencies.map(a => a.slug)));
  useEffect(() => {
    const newlyLoaded = agencies.filter(a => !knownAgencySlugsRef.current.has(a.slug));
    if (newlyLoaded.length === 0) return;
    for (const a of newlyLoaded) knownAgencySlugsRef.current.add(a.slug);
    const slugs = agencies.map(a => a.slug);
    const turnOn = newlyLoaded.filter(a => !agencyStartsOff(a.slug, slugs)).map(a => a.slug);
    setSelectedAgencies(prev => {
      const next = new Set(prev);
      for (const slug of turnOn) next.add(slug);
      return next;
    });
  }, [agencies]);
  const [selectedModes, setSelectedModes] = useState<Set<number>>(() => {
    const modes = parseModesParam(searchParams);
    if (!onDemandAllowed) modes.delete(ON_DEMAND_MODE);
    return modes;
  });
  // CIV-4422: the map opens on Now (p=now, or a link with no period), which follows the clock; a link naming a period
  // opens on it. Picking a period holds it; picking Now follows the clock again.
  const [periodSetting, setPeriodSetting] = useState<PeriodSetting>(() => readUrlParam(searchParams, MAP_URL.period) ?? NOW_PERIOD);
  // Now reads the shared clock (nowTimezone, resolved live in Interval from the agency open now): with no zone it draws
  // 'all' rather than the viewer's hour, and its picker is greyed out.
  const clockPeriod = useNowPeriod(periodSetting, nowTimezone);
  const period = nowPeriodOrAll(periodSetting, nowTimezone, clockPeriod);
  const periodRef = useRef(period);
  periodRef.current = period;
  const setPeriod = useCallback((next: SetStateAction<TimePeriod>) => {
    setPeriodSetting(typeof next === 'function' ? next(periodRef.current) : next);
  }, []);
  const setPeriodNow = useCallback(() => setPeriodSetting(NOW_PERIOD), []);
  const [hideSpan, setHideSpan] = useState(() => {
    try {
      const fromLink = readUrlParam(keptMapLink ?? currentSearch(), MAP_URL.hideSpan);
      if (fromLink != null) return fromLink;
      const saved = localStorage.getItem('atlas_pref_hide_span');
      return saved == null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  // #720: part-time routes are hidden by default on every build. A shared link (limited=0) or a
  // saved preference keeps its meaning; only a visitor with neither gets the new default.
  const [hideLimitedService, setHideLimitedService] = useState(() => {
    try {
      const fromLink = readUrlParam(keptMapLink ?? currentSearch(), MAP_URL.hideLimited);
      if (fromLink != null) return fromLink;
      const saved = localStorage.getItem('atlas_pref_hide_limited');
      return saved == null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [livePollingOnly, setLivePollingOnly] = useState(false);
  return {
    maxHeadway, setMaxHeadway,
    selectedAgencies, setSelectedAgencies, setSelectedAgenciesByUser, addAgencyToLink,
    agencyUrlRuleRef, agencySelectionUserChangedRef,
    selectedModes, setSelectedModes,
    period, setPeriod, periodSetting, setPeriodNow,
    hideSpan, setHideSpan,
    hideLimitedService, setHideLimitedService,
    livePollingOnly, setLivePollingOnly,
  };
}

export function useMapFilterPersistence({ maxHeadway, day, dayHeld, hideSpan, hideLimitedService, selectedAgencies, agencies, selectedModes, agencyUrlRuleRef, agencySelectionUserChangedRef, keptMapLink }: {
  keptMapLink: string | null;
  maxHeadway: number;
  day: DayType;
  /** The day is claimed (link, saved, or picked this visit): only then is it saved as the preference; a clock-followed day never is. */
  dayHeld?: boolean;
  hideSpan: boolean;
  hideLimitedService: boolean;
  selectedAgencies: Set<string>;
  agencies: Agency[];
  selectedModes: Set<number>;
  agencyUrlRuleRef: React.MutableRefObject<AgencyUrlRule | null>;
  agencySelectionUserChangedRef: React.MutableRefObject<boolean>;
}) {
  // Filters a shared link set when the page opened apply to this visit only; they become the
  // saved preference once the viewer changes them (#891). Mirrors each initializer's URL read.
  const [filtersFromUrl] = useState(() => {
    const sp = new URLSearchParams(keptMapLink ?? currentSearch());
    return {
      headway: urlParamPresent(sp, MAP_URL.headway),
      day: urlParamPresent(sp, MAP_URL.day),
      span: urlParamPresent(sp, MAP_URL.hideSpan),
      limited: urlParamPresent(sp, MAP_URL.hideLimited),
    };
  });
  usePersistedFilterPref(HEADWAY_PREF_KEY, String(maxHeadway), filtersFromUrl.headway);
  usePersistedFilterPref(DAY_PREF_KEY, day, filtersFromUrl.day, dayHeld);
  usePersistedFilterPref('atlas_pref_hide_span', String(hideSpan), filtersFromUrl.span);
  usePersistedFilterPref('atlas_pref_hide_limited', String(hideLimitedService), filtersFromUrl.limited);
  useEffect(() => {
    syncUrlParams(urlParamUpdate(MAP_URL.hideSpan, hideSpan));
  }, [hideSpan]);
  useEffect(() => {
    syncUrlParams(urlParamUpdate(MAP_URL.hideLimited, hideLimitedService));
  }, [hideLimitedService]);
  useEffect(() => {
    if (!shouldPersistAgencySelection(agencyUrlRuleRef.current, agencySelectionUserChangedRef.current)) return;
    try {
      const off = agencies.filter(a => !selectedAgencies.has(a.slug)).map(a => a.slug);
      localStorage.setItem(AGENCY_PREF_STORAGE_KEY, JSON.stringify(off));
    } catch {}
  }, [selectedAgencies, agencies, agencySelectionUserChangedRef, agencyUrlRuleRef]);
  // Agency selection in the share URL. Wait for the catalog (an include list built from a
  // partial catalog would be wrong); keep an incoming shared link untouched until the viewer
  // changes the selection.
  useEffect(() => {
    if (agencies.length === 0) return;
    if (agencyUrlRuleRef.current && !agencySelectionUserChangedRef.current) return;
    syncUrlParams(encodeSelectionParams(selectedAgencies, agencies.map(a => a.slug)));
  }, [selectedAgencies, agencies, agencySelectionUserChangedRef, agencyUrlRuleRef]);
  useEffect(() => {
    syncUrlParams({ [MODES_PARAM]: encodeModesParam(selectedModes) });
  }, [selectedModes]);
}

export function useFilterUrlSync({ maxHeadway, periodSetting, keptMapLink }: { maxHeadway: number; periodSetting: PeriodSetting; keptMapLink: string | null }) {
  // Sync filter state (maxHeadway, period) to URL for active view persistence (refresh/share).
  // On load: URL wins (see initializers), else LS/default; effects then ensure URL reflects
  // current (like lat/lon/z). Every value is written, h=60 and p=all included, so a copied link reopens this view (#1141).
  // CIV-7210: History uses the same h and p for its own Frequency and Time, so while the map's come from its kept link they stay out
  // of History's address; useLinkPathRewrite writes them when the map's own view opens. Not a dependency: leaving History alone writes nothing.
  useEffect(() => {
    if (keptMapLink !== null) return;
    syncUrlParams(urlParamUpdate(MAP_URL.headway, maxHeadway));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxHeadway]);

  useEffect(() => {
    if (keptMapLink !== null) return;
    // CIV-4422: p=now while the map follows the clock, so a shared link opens on Now too.
    syncUrlParams(urlParamUpdate(MAP_URL.period, periodSetting));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodSetting]);
}

export function useLinkPathRewrite({ pathname, showUi, showSelectionUi, maxHeadway, periodSetting, hideSpan, hideLimitedService, selectedRoute, selectedStop, selectedOnDemandSelection, agencies, selectedAgencies, selectedModes, compareActive, compareSide }: {
  pathname: string;
  showUi: boolean;
  showSelectionUi: boolean;
  maxHeadway: number;
  periodSetting: PeriodSetting;
  hideSpan: boolean;
  hideLimitedService: boolean;
  selectedRoute: string | null;
  selectedStop: string | null;
  selectedOnDemandSelection: string | null;
  agencies: Agency[];
  selectedAgencies: Set<string>;
  selectedModes: Set<number>;
  compareActive: boolean;
  compareSide: CompareSide | null;
}) {
  // A tab switch opens the new view on a bare path (App's setActiveApp), and the effects above write only on a change,
  // so coming back left the link without the map's filters and a copied link opened on the viewer's own (CIV-1139).
  // When the map's own view opens again it writes its whole link once; any view showing the map writes its position.
  const linkPathRef = useRef(pathname);
  useEffect(() => {
    if (linkPathRef.current === pathname) return;
    linkPathRef.current = pathname;
    const saved = getSavedView();
    if (showUi || showSelectionUi) syncUrlParams(saved ? linkUpdate(MAP_URL, urlView(saved.lat, saved.lon, saved.zoom)) : {});
    if (!showUi) return;
    syncUrlParams({
      ...linkUpdate(MAP_URL, { headway: maxHeadway, period: periodSetting, hideSpan, hideLimited: hideLimitedService, route: selectedRoute, stop: selectedStop, onDemand: selectedOnDemandSelection }),
      ...(agencies.length ? encodeSelectionParams(selectedAgencies, agencies.map(a => a.slug)) : {}),
      [MODES_PARAM]: encodeModesParam(selectedModes),
      ...encodeCompareSideParams(compareActive ? compareSide : null),
    });
  // Only a path change rewrites the whole link; each value's own effect above keeps it current.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, showUi, showSelectionUi]);
}
