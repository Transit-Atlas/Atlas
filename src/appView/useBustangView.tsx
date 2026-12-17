import { useState, useEffect, useMemo, useCallback } from 'react';
import { FEATURES } from '../../shared/config';
import { NEARBY_METERS, parseNearbyChoice, type NearbyChoice } from '../../shared/connections';
import { splitRouteKey } from '../../shared/routeKey';
import { type DayType } from '../../shared/dayTypes';
import { syncUrlParams } from '../../shared/syncUrlParams';
import { currentSearch, rawParam, readUrlParam } from '../../shared/urlSchema';
import { BustangRouteDepartures, BustangStopConnections } from '../components/research/BustangCardSections';
import { BUSTANG_WITHIN_PARAM, bustangMapSlugs, bustangStopFor, useBustangData } from '../utils/bustangConnections';
import type { StopCardExtraInput } from '../components/Interval/SidebarControls';

/** Bustang connections' data, its walking distance, top bar and card sections. */
export function useBustangView({ inBustang, day, pathname }: { inBustang: boolean; day: DayType; pathname: string }) {
  const bustangData = useBustangData(inBustang);
  const [bustangWithin, setBustangWithin] = useState<NearbyChoice>(() => parseNearbyChoice(readUrlParam(currentSearch(), rawParam(BUSTANG_WITHIN_PARAM)) ?? null));
  useEffect(() => {
    if (inBustang) syncUrlParams({ [BUSTANG_WITHIN_PARAM]: bustangWithin === NEARBY_METERS ? null : String(bustangWithin) });
  }, [inBustang, bustangWithin, pathname]);
  const bustangSlugs = useMemo(() => bustangMapSlugs(bustangData), [bustangData]);
  // The connections top bar (CIV-1353, local only): its wait and side; the walk is the view's distance above.
  const [connectionWait, setConnectionWait] = useState(15);
  const [connectionSide, setConnectionSide] = useState<'after' | 'before'>('after');
  const connectionsBar = useMemo(() => (inBustang && FEATURES.connectionsBar ? {
    wait: connectionWait, setWait: setConnectionWait,
    distance: bustangWithin, setDistance: (m: number) => setBustangWithin(parseNearbyChoice(String(m))),
    side: connectionSide, setSide: setConnectionSide,
  } : null), [inBustang, connectionWait, bustangWithin, connectionSide]);
  const bustangRouteExtra = useCallback((key: string) => {
    if (!bustangData) return null;
    const { agencySlug, routeId } = splitRouteKey(key);
    if (agencySlug !== bustangData.hub.slug) return null;
    return <BustangRouteDepartures data={bustangData} day={day} within={bustangWithin} routeId={routeId} />;
  }, [bustangData, day, bustangWithin]);
  const bustangStopExtra = useCallback((stop: StopCardExtraInput) => {
    const found = bustangData ? bustangStopFor(bustangData, stop) : null;
    return found && bustangData ? <BustangStopConnections data={bustangData} day={day} within={bustangWithin} stop={found} /> : null;
  }, [bustangData, day, bustangWithin]);
  return { bustangData, bustangWithin, setBustangWithin, bustangSlugs, connectionsBar, bustangRouteExtra, bustangStopExtra };
}
