import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from 'react';
import StudioPanel from '../../components/ui/WidePanel';
import { PanelBody } from '../../components/ui/Panel';
import { SearchResultsList } from '../../components/Interval/SearchResultsList';
import { useColorMode } from '../../hooks/useColorMode';
import { VehicleNumberResults, useVehiclesByNumber } from '../live/liveVehicles/VehicleNumberResults';
import { LiveListLoading } from '../live/liveVehicles/LiveListEmpty';
import { RouteGroupList } from '../live/liveVehicles/RouteGroupList';
import { useLiveRouteGroups } from '../live/liveVehicles/useLiveRouteGroups';
import { useGroupsInView } from '../live/liveVehicles/useLiveListModel';
import { SidebarCardSection } from '../../components/Interval/cardUi';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useAgencies } from '../../hooks/useAgencies';
import { useViewport } from '../../context/ViewportContext';
import type { StudioLiveVehicles } from './useStudioLiveVehicles';
import { routeListResults } from '../../utils/searchResults';
import { LIVE_NO_ROUTE_MATCHES, NO_MATCHING_ROUTES, liveListTitle, searchGroupHeadLabel } from '../../../shared/noticeCopy';
import { splitRouteKey } from '../../../shared/routeKey';
import type { LiveRowGap } from '../../../shared/liveWording';

/**
 * CIV-2001 (Ryan: "In Studio should we have the search bar too"; option 1): the main map's search box, in Studio's top bar.
 * App owns the box and its words; Studio reads them here. The results are the main map's shared list, over the open page's
 * own routes, so every result opens something the page has.
 */
export interface StudioSearchState {
  query: string;
  focused: boolean;
  setQuery: (q: string) => void;
  setFocused: (focused: boolean) => void;
}

export const STUDIO_NO_SEARCH: StudioSearchState = { query: '', focused: false, setQuery: () => {}, setFocused: () => {} };
const StudioSearchContext = createContext<StudioSearchState>(STUDIO_NO_SEARCH);
export const StudioSearchProvider = StudioSearchContext.Provider;

/** Whether the search's results take the panel's place: the box has focus and something typed, as on the main map. */
export function useStudioSearchOpen(): boolean {
  const { query, focused } = useContext(StudioSearchContext);
  return focused && query.trim() !== '';
}

/** The results panel, in the page panel's place while a search is open. */
export function StudioRouteSearch({ agencySlug, agencyName, routes, onPick, frameStyle }: {
  agencySlug: string;
  agencyName: string;
  routes: ReadonlyArray<{ route: string; longName?: string | null; routeType?: number | null }>;
  onPick: (route: string) => void;
  frameStyle: CSSProperties;
}) {
  const { query, setQuery, setFocused } = useContext(StudioSearchContext);
  const results = useMemo(() => routeListResults(routes.map(r => ({ ...r, agencySlug, agencyName })), query), [routes, agencySlug, agencyName, query]);
  // A result's key is "<agency>::<route>"; the page opens the route by its own name.
  const routeOf = useMemo(() => new Map(results.map(r => [r.key, r.key.slice(r.key.indexOf('::') + 2)])), [results]);
  return (
    <StudioPanel style={frameStyle} aria-label={query}>
      <PanelBody className="px-4 pt-4">
        <SearchResultsList
          query={query}
          displayAgencyGroups={[]}
          displayRouteResults={results}
          agencySections={{ inView: [], elsewhere: [] }}
          routeSections={{ inView: results, elsewhere: [] }}
          routesFirst
          agencyResultsHeadLabel=""
          routeResultsHeadLabel={searchGroupHeadLabel('routes', results.length)}
          matchedAgencyGroups={[]}
          selectedRoute={null}
          setSelectedRoute={key => { const r = key && routeOf.get(key); if (r) onPick(r); }}
          setQuery={setQuery}
          setSearchFocused={setFocused}
          saveRecentSearch={() => {}}
          displayForRouteKey={() => ({ headway: null, limited: false })}
          emptyText={NO_MATCHING_ROUTES}
        />
      </PanelBody>
    </StudioPanel>
  );
}

const NO_LAYERS: Record<string, GeoJSON.FeatureCollection> = {};

/**
 * CIV-6048 (Ryan: "i literally asked for these both to be brought up to parity"): the Live pages' search, as main Live's: its
 * routes running on screen narrowed by the words typed, each with its live spacing (RouteGroupList), a vehicle's whole number
 * found by name (CIV-6001), and Live's own words when nothing matches.
 */
export function StudioLiveSearch({ agencySlug, live, gaps, dot, onPick, frameStyle }: {
  agencySlug: string;
  /** The "Live" heading's status dot, as on the page's list (CIV-6382). */
  dot?: ReactNode;
  live: Pick<StudioLiveVehicles, 'vehicles' | 'buses' | 'answered'>;
  /** Each route's live spacing by its route key (CIV-6089); absent, every row shows its count. */
  gaps?: ReadonlyMap<string, LiveRowGap>;
  /** The route's number, as riders know it. */
  onPick: (routeShortName: string) => void;
  frameStyle: CSSProperties;
}) {
  const { query, setQuery, setFocused } = useContext(StudioSearchContext);
  const geo = useAgencyGeo(agencySlug);
  const layers = useMemo(() => (geo ? { [agencySlug]: geo } : NO_LAYERS), [geo, agencySlug]);
  const { bounds } = useViewport();
  const { listed: groups } = useGroupsInView(useLiveRouteGroups(live.vehicles, query, layers, NO_LAYERS), bounds);
  const found = useVehiclesByNumber(live.vehicles, query);
  const { agencies } = useAgencies();
  const colorMode = useColorMode();
  const done = () => { setQuery(''); setFocused(false); };
  return (
    <StudioPanel style={frameStyle} aria-label={query}>
      <PanelBody className="px-4 pt-4">
        <SidebarCardSection label={liveListTitle(null)} lead={dot}>
          {/* The rows carry their own side spacing, as in main Live's panel. */}
          <div className="-mx-4">
            {found.length > 0 && <VehicleNumberResults found={found} colorMode={colorMode} modeWordFor={live.buses.modeWordFor} vehicleNounFor={live.buses.vehicleNounFor} onOpen={live.buses.openVehicle} onSearchDone={done} />}
            {groups.length > 0
              ? <RouteGroupList groups={groups} selectedRoute={null} colorMode={colorMode} multipleAgencies={false} agencies={agencies} gaps={gaps} onRouteClick={key => { onPick(splitRouteKey(key).routeId); done(); }} />
              : found.length === 0 && (live.answered ? <PanelEmpty>{LIVE_NO_ROUTE_MATCHES}</PanelEmpty> : <LiveListLoading />)}
          </div>
        </SidebarCardSection>
      </PanelBody>
    </StudioPanel>
  );
}
