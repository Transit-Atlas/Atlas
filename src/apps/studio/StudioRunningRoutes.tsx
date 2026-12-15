import { useMemo } from 'react';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useAgencies } from '../../hooks/useAgencies';
import { useColorMode } from '../../hooks/useColorMode';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { liveListTitle } from '../../../shared/noticeCopy';
import { SidebarCardSection } from '../../components/Interval/cardUi';
import { RouteGroupList } from '../live/liveVehicles/RouteGroupList';
import { useLiveRouteGroups } from '../live/liveVehicles/useLiveRouteGroups';
import { splitRouteKey } from '../../../shared/routeKey';

const NO_LAYERS: Record<string, GeoJSON.FeatureCollection> = {};

/**
 * CIV-6000 (Ryan: "i literally asked for these both to be brought up to parity"): every route with a vehicle out now, each with
 * its count and how many are late, under the agency's weekly figures: main Live's own list (RouteGroupList), under its title.
 */
export default function StudioRunningRoutes({ slug, vehicles, onPick }: { slug: string; vehicles: LiveVehicle[]; /** The route's number, as riders know it. */ onPick: (routeShortName: string) => void }) {
  const geo = useAgencyGeo(slug);
  const { agencies } = useAgencies();
  const colorMode = useColorMode();
  const layers = useMemo(() => (geo ? { [slug]: geo } : NO_LAYERS), [geo, slug]);
  const groups = useLiveRouteGroups(vehicles, '', layers, NO_LAYERS);
  if (!groups.length) return null;
  return (
    <SidebarCardSection label={liveListTitle(null)}>
      {/* The rows carry their own side spacing, as in main Live's panel. */}
      <div className="-mx-4">
        <RouteGroupList groups={groups} selectedRoute={null} colorMode={colorMode} multipleAgencies={false} agencies={agencies} onRouteClick={key => onPick(splitRouteKey(key).routeId)} />
      </div>
    </SidebarCardSection>
  );
}
