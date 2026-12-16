import { useMemo } from 'react';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useAgencies } from '../../hooks/useAgencies';
import { useColorMode } from '../../hooks/useColorMode';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { liveListTitle } from '../../../shared/noticeCopy';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { SidebarCardSection } from '../../components/Interval/cardUi';
import { RouteGroupList } from '../live/liveVehicles/RouteGroupList';
import { OutsideViewHead } from '../live/liveVehicles/OutsideViewHead';
import { useGroupsInView } from '../live/liveVehicles/useLiveListModel';
import { useViewport } from '../../context/ViewportContext';
import { useLiveRouteGroups } from '../live/liveVehicles/useLiveRouteGroups';
import { splitRouteKey } from '../../../shared/routeKey';

const NO_LAYERS: Record<string, GeoJSON.FeatureCollection> = {};

/**
 * CIV-6000 (Ryan: "i literally asked for these both to be brought up to parity"): every route with a vehicle on screen now, each with
 * its count and how many are late, under the agency's weekly figures: main Live's own list (RouteGroupList), under its title.
 */
export default function StudioRunningRoutes({ slug, vehicles, only = null, none = null, onPick }: { slug: string; vehicles: LiveVehicle[]; /** The routes of the card's picked mode pill (CIV-5554); null for all. */ only?: ReadonlySet<string> | null; /** Said when none of those is out, so the list never just vanishes. */ none?: string | null; /** The route's number, as riders know it. */ onPick: (routeShortName: string) => void }) {
  const geo = useAgencyGeo(slug);
  const { agencies } = useAgencies();
  const colorMode = useColorMode();
  const layers = useMemo(() => (geo ? { [slug]: geo } : NO_LAYERS), [geo, slug]);
  const running = useLiveRouteGroups(vehicles, '', layers, NO_LAYERS);
  const picked = useMemo(() => (only ? running.filter(g => only.has(g.routeShortName)) : running), [only, running]);
  // CIV-6048: the routes on screen, as main Live lists them (Ryan on CIV-3049, "The list always matches the map").
  const { bounds } = useViewport();
  const { listed: groups, offScreenOnly } = useGroupsInView(picked, bounds);
  if (!groups.length) return none ? <PanelEmpty>{none}</PanelEmpty> : null;
  return (
    <SidebarCardSection label={liveListTitle(null)}>
      {/* The rows carry their own side spacing, as in main Live's panel. */}
      <div className="-mx-4">
        {offScreenOnly && <OutsideViewHead vehicles={groups.reduce((n, g) => n + g.vehicles.length, 0)} />}
        <RouteGroupList groups={groups} selectedRoute={null} colorMode={colorMode} multipleAgencies={false} agencies={agencies} onRouteClick={key => onPick(splitRouteKey(key).routeId)} />
      </div>
    </SidebarCardSection>
  );
}
