import { useMemo, type ReactNode } from 'react';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useAgencies } from '../../hooks/useAgencies';
import { useColorMode } from '../../hooks/useColorMode';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { liveListTitle } from '../../../shared/noticeCopy';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { SidebarCardSection } from '../../components/Interval/cardUi';
import { RouteGroupList } from '../live/liveVehicles/RouteGroupList';
import { OutsideViewHead } from '../live/liveVehicles/OutsideViewHead';
import { inBounds, useGroupsInView } from '../live/liveVehicles/useLiveListModel';
import { LiveListLoading, LiveNoneActive } from '../live/liveVehicles/LiveListEmpty';
import { LiveHeaderDot } from '../live/liveVehicles/LiveHeaderDot';
import { liveHeaderStatus } from '../live/liveVehicles/useLiveRouteList';
import type { StudioLiveVehicles } from './useStudioLiveVehicles';
import { useViewport } from '../../context/ViewportContext';
import { useLiveRouteGroups } from '../live/liveVehicles/useLiveRouteGroups';
import { splitRouteKey } from '../../../shared/routeKey';
import type { LiveRowGap } from '../../../shared/liveWording';

/** Whether the page's feed has answered, and its error. */
type LiveFeedState = Pick<StudioLiveVehicles, 'answered' | 'feedError'>;

const NO_LAYERS: Record<string, GeoJSON.FeatureCollection> = {};

/**
 * The routes Studio's Live lists now, read once for the list and the agency card's mode pills. CIV-6048: the routes on screen, as
 * main Live lists them (Ryan on CIV-3049, "The list always matches the map").
 */
export function useStudioRunning(slug: string, vehicles: LiveVehicle[]) {
  const geo = useAgencyGeo(slug);
  const layers = useMemo(() => (geo ? { [slug]: geo } : NO_LAYERS), [geo, slug]);
  const { bounds } = useViewport();
  const { listed: groups, offScreenOnly } = useGroupsInView(useLiveRouteGroups(vehicles, '', layers, NO_LAYERS), bounds);
  const names = useMemo(() => new Set(groups.map(g => g.routeShortName)), [groups]);
  const inView = useMemo(() => (bounds ? vehicles.filter(v => inBounds(v, bounds)).length : vehicles.length), [vehicles, bounds]);
  return { groups, names, offScreenOnly, inView };
}

/**
 * CIV-6382 (Ryan: "i literally asked for these both to be brought up to parity"): the "Live" heading's status dot, main Live's own
 * (LiveHeaderDot), read from this page's one feed by the same rule: green while its vehicles show, the feed's Delayed or
 * Unavailable state, amber while loading or when its vehicles are all off screen.
 */
export function StudioLiveDot({ live, running }: { live: Pick<StudioLiveVehicles, 'answered' | 'feedError' | 'vehicles' | 'status'>; running: ReturnType<typeof useStudioRunning> }) {
  return (
    <LiveHeaderDot
      isZoomedIn
      headerStatus={liveHeaderStatus(live.status.liveStatusFeeds)}
      vehiclesInViewport={running.inView}
      isLoading={!live.answered}
      hasAnyError={!!live.feedError && live.vehicles.length === 0}
      hasLiveElsewhere={running.offScreenOnly}
    />
  );
}

/**
 * CIV-6000 (Ryan: "i literally asked for these both to be brought up to parity"): every route with a vehicle on screen now, each with
 * how far apart its vehicles are now (CIV-6089: its slower direction's reading, or its count with none) and how many are late, under the agency's weekly figures: main Live's own list (RouteGroupList), under its title.
 */
export default function StudioRunningRoutes({ running: { groups: running, offScreenOnly }, feed = null, dot, only = null, none = null, gaps, onPick }: { running: ReturnType<typeof useStudioRunning>; /** The page's feed: with no vehicle to list, the section says why, as main Live's panel does (CIV-6392); null: nothing shows. */ feed?: LiveFeedState | null; /** The heading's status dot (CIV-6382). */ dot?: ReactNode; /** The routes of the card's picked mode pill (CIV-5554); null for all. */ /** Each route's live spacing by its route key (CIV-6089); absent, every row shows its count. */ gaps?: ReadonlyMap<string, LiveRowGap>; only?: ReadonlySet<string> | null; /** Said when none of those is out, so the list never just vanishes. */ none?: string | null; /** The route's number, as riders know it. */ onPick: (routeShortName: string) => void }) {
  const { agencies } = useAgencies();
  const colorMode = useColorMode();
  const groups = useMemo(() => (only ? running.filter(g => only.has(g.routeShortName)) : running), [only, running]);
  if (!running.length && feed) {
    return (
      <SidebarCardSection label={liveListTitle(null)} lead={dot}>
        {/* A failed feed adds no words here: the map's status pill says it (CIV-1768), on both pages. */}
        {!feed.answered ? <LiveListLoading /> : feed.feedError ? null : <LiveNoneActive />}
      </SidebarCardSection>
    );
  }
  if (!groups.length) return none ? <PanelEmpty>{none}</PanelEmpty> : null;
  return (
    <SidebarCardSection label={liveListTitle(null)} lead={dot}>
      {/* The rows carry their own side spacing, as in main Live's panel. */}
      <div className="-mx-4">
        {offScreenOnly && <OutsideViewHead vehicles={groups.reduce((n, g) => n + g.vehicles.length, 0)} />}
        <RouteGroupList groups={groups} selectedRoute={null} colorMode={colorMode} multipleAgencies={false} agencies={agencies} gaps={gaps} onRouteClick={key => onPick(splitRouteKey(key).routeId)} />
      </div>
    </SidebarCardSection>
  );
}
