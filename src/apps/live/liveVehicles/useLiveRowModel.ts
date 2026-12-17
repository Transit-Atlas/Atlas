import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { LiveRowGap } from '../../../../shared/liveWording';
import { sameLiveRowGap } from '../../../utils/liveRowValue';
import { cardRowKey, directionSectionGroups, rowDirectionKey, type CardRowKey } from '../../../../shared/liveGrouping';
import { directionSummary } from './directionSummary';
import type { RouteGroup, SetState } from './types';
import type { useLiveRouteCard } from './useLiveRouteCard';

type Args = {
  selectedRoute: string | null;
  selectedGroup: RouteGroup | null;
  vehiclesByDirection: Map<string, LiveVehicle[]> | null;
  selectedRouteModeWord: string;
  routeCard: ReturnType<typeof useLiveRouteCard>['routeCard'];
  canGroupByDirection: boolean;
  directionLabels: Map<number, string>;
  setSelectedDirection: SetState<string | null>;
  /** The rows and directions the card draws now (useLiveDirectionModel). */
  cardRows: readonly CardRowKey[];
  drawnDirections: ReadonlySet<number>;
};

/** Each destination shown once, on the route card's own row: its vehicles, its gap, and the vehicles no row names. */
export function useLiveRowModel({ selectedRoute, selectedGroup, vehiclesByDirection, selectedRouteModeWord, routeCard, canGroupByDirection, directionLabels, setSelectedDirection, cardRows, drawnDirections }: Args) {
  // #1877 (Ryan: "I don't like how the Live vehicles is separate here from the regular destinations"; "Even inside Live mode
  // you are proposing we show every destination twice?"): each destination shows once, on the route card's own row. Under
  // its name: its vehicles (the same group the row opens, so the count is the one the list shows) and its longest gap.
  // "Right now" and the vehicle list then repeat no destination: "Right now" hands its gaps over (onDestinationGaps) and
  // the list keeps only vehicles no row names (Direction unclear, an unmatched headsign).
  const [destinationGaps, setDestinationGaps] = useState<ReadonlyMap<number, ReadonlyMap<string, LiveRowGap>>>(new Map());
  useEffect(() => setDestinationGaps(new Map()), [selectedRoute]);
  const onDestinationGaps = useCallback((directionId: number, gaps: ReadonlyMap<string, LiveRowGap>) => {
    setDestinationGaps(prev => {
      const old = prev.get(directionId);
      if (old && old.size === gaps.size && [...gaps].every(([k, m]) => sameLiveRowGap(old.get(k), m))) return prev;
      return new Map(prev).set(directionId, gaps);
    });
  }, []);
  // #1619 (Ryan, 2026-12-12: "There are still 2 lists for each direction here"): without route rows, "Right now" shows a
  // figures block per direction; each direction's vehicles row goes under its own block, never in a second list after.
  const [shownDirs, setShownDirs] = useState<readonly number[]>([]);
  const onShownDirections = useCallback((ids: readonly number[]) => setShownDirs(prev => (prev.join() === ids.join() ? prev : ids)), []);
  const liveRowFor = useCallback((feature: { headsign?: unknown; directionId?: number | null }) => {
    // CIV-5252 (Ryan picked 1: Studio's rows "actually looks pretty good"): every route card row reads its own vehicles and live gaps,
    // as Studio's do, not only where the vehicles group by a named direction; a row none of the vehicles matches keeps its schedule.
    if (!selectedGroup || !vehiclesByDirection) return null;
    const key = cardRowKey(feature, selectedGroup.routeShortName, k => cardRows.some(r => r.key === k));
    const vehicles = key ? vehiclesByDirection.get(key) : undefined;
    if (!key || !vehicles?.length) return null;
    const gap = [...destinationGaps.values()].map(g => g.get(key)).find(m => m != null);
    const summary = directionSummary(vehicles, selectedRouteModeWord);
    return { key, subLabel: summary, gap, onClick: () => setSelectedDirection(prev => (prev === key ? null : key)) };
  }, [selectedGroup, vehiclesByDirection, selectedRouteModeWord, destinationGaps, setSelectedDirection, cardRows]);
  // #1877: live vehicles whose trips end at a stop none of the card's rows goes to (destinationKeys names that group by
  // the stop) sit in their own direction's section, as a row of their own, never in a list after the card.
  const sectionGroups = useMemo(() => {
    if (!routeCard || !selectedGroup || !vehiclesByDirection || !canGroupByDirection) return new Map<number, [string, LiveVehicle[]][]>();
    const rowKeys = new Set([...cardRows.map(r => r.key), ...routeCard.currentRoute.directions.map(d => rowDirectionKey(d.headsign, selectedGroup.routeShortName)).filter((k): k is string => !!k)]);
    return directionSectionGroups(vehiclesByDirection, rowKeys, directionLabels, drawnDirections);
  }, [routeCard, selectedGroup, vehiclesByDirection, canGroupByDirection, directionLabels, cardRows, drawnDirections]);

  return { destinationGaps, onDestinationGaps, shownDirs, onShownDirections, liveRowFor, sectionGroups };
}
