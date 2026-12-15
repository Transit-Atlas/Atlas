import { createContext, useContext, useMemo, type CSSProperties } from 'react';
import StudioPanel from '../../components/ui/WidePanel';
import { PanelBody } from '../../components/ui/Panel';
import { SearchResultsList } from '../../components/Interval/SearchResultsList';
import { useColorMode } from '../../hooks/useColorMode';
import { PickVehicleList } from '../live/liveVehicles/PickVehicleList';
import { isVehicleNumber } from '../live/liveVehicles/useLiveRouteGroups';
import type { StudioLiveVehicles } from './useStudioLiveVehicles';
import { routeListResults } from '../../utils/searchResults';
import { NO_MATCHING_ROUTES, searchGroupHeadLabel } from '../../../shared/noticeCopy';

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
export function StudioRouteSearch({ agencySlug, agencyName, routes, onPick, frameStyle, live }: {
  agencySlug: string;
  agencyName: string;
  routes: ReadonlyArray<{ route: string; longName?: string | null; routeType?: number | null }>;
  onPick: (route: string) => void;
  frameStyle: CSSProperties;
  /** CIV-6001: the Live page's vehicles, so a vehicle's whole number finds it, as on main Live; its row opens its card. */
  live?: Pick<StudioLiveVehicles, 'vehicles' | 'buses'>;
}) {
  const { query, setQuery, setFocused } = useContext(StudioSearchContext);
  const results = useMemo(() => routeListResults(routes.map(r => ({ ...r, agencySlug, agencyName })), query), [routes, agencySlug, agencyName, query]);
  const found = useMemo(() => (live?.vehicles ?? []).filter(v => isVehicleNumber(v, query)), [live?.vehicles, query]);
  const colorMode = useColorMode();
  // A result's key is "<agency>::<route>"; the page opens the route by its own name.
  const routeOf = useMemo(() => new Map(results.map(r => [r.key, r.key.slice(r.key.indexOf('::') + 2)])), [results]);
  return (
    <StudioPanel style={frameStyle} aria-label={query}>
      <PanelBody className="px-4 pt-4">
        {live && found.length > 0 && (
          // The rows carry their own side spacing, as in main Live's panel.
          <div className="-mx-4">
            <PickVehicleList pickVehicles={found} colorMode={colorMode} modeWordFor={live.buses.modeWordFor} vehicleNounFor={live.buses.vehicleNounFor} onPick={v => { live.buses.openVehicle(v); setQuery(''); setFocused(false); }} />
          </div>
        )}
        {(results.length > 0 || found.length === 0) && <SearchResultsList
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
        />}
      </PanelBody>
    </StudioPanel>
  );
}
