import React, { useEffect, useState } from 'react';
import { HEADING_GAP, HOVER_TRANSITION, LIST_ROW_DIM, LIST_ROW_PRIMARY, PANEL_SECTION_HEAD, SELECTION_ACTIVE_TEXT } from '../../styles';
import type { AgencySearchGroup } from '../../utils/agencySearch';
import { SEARCH_RESULTS_PROPS } from '../../utils/searchRegion';
import type { RouteSearchResult, StopSearchResult } from '../../utils/searchResults';
import RouteListRow from '../RouteListRow';
import AgencyName from '../ui/AgencyName';
import { routeRowRight, stoppedRouteRight } from './SearchSuggestionsPanel';
import { splitRouteKey } from '../../../shared/routeKey';
import { nameCase, routesShortLabel } from '../../../shared/format';
import { agencyNames } from '../../../shared/agencyName';
import type { RouteListDisplay } from '../../../shared/effectiveHeadway';
import ListRow from '../ui/ListRow';
import PanelEmpty from '../ui/PanelEmpty';
import type { AreaSearchResult } from '../../../shared/areaSearch';
import { countOf } from '../../../shared/overflowText';
import { NO_SEARCH_MATCHES_NEAR_MAP, SHOW_MORE_RESULTS_LABEL, searchGroupHeadLabel } from '../../../shared/noticeCopy';

interface SearchSplitListProps<T> {
  headLabel: string;
  inView: T[];
  elsewhere: T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
}

export function SearchSplitList<T>({
  headLabel,
  inView,
  elsewhere,
  itemKey,
  renderItem,
}: SearchSplitListProps<T>) {
  if (inView.length === 0 && elsewhere.length === 0) return null;
  const items = [...inView, ...elsewhere];
  return (
    <div className="flex flex-col">
      <div className={`${PANEL_SECTION_HEAD} ${HEADING_GAP}`}>{headLabel}</div>
      {items.map(item => <React.Fragment key={itemKey(item)}>{renderItem(item)}</React.Fragment>)}
    </div>
  );
}

/** How long results must hold still before they are read out, so typing isn't answered letter by letter. */
const ANNOUNCE_AFTER_MS = 500;

/** A status line only screen readers get. It starts empty: a reader skips text that is there when the line appears. */
function SearchAnnouncement({ text }: { text: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(text), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return <p role="status" className="sr-only">{said}</p>;
}

interface SearchResultsListProps {
  query: string;
  /** Metro areas matching the query; selecting one zooms the map to it. */
  areaResults?: AreaSearchResult[];
  onSelectArea?: (area: AreaSearchResult) => void;
  displayAgencyGroups: AgencySearchGroup[];
  displayRouteResults: RouteSearchResult[];
  displayStopResults?: StopSearchResult[];
  agencySections: { inView: AgencySearchGroup[]; elsewhere: AgencySearchGroup[] };
  routeSections: { inView: RouteSearchResult[]; elsewhere: RouteSearchResult[] };
  stopSections?: { inView: StopSearchResult[]; elsewhere: StopSearchResult[] };
  routesFirst: boolean;
  agencyResultsHeadLabel: string;
  routeResultsHeadLabel: string;
  stopResultsHeadLabel?: string;
  matchedAgencyGroups: AgencySearchGroup[];
  selectedRoute: string | null;
  setSelectedRoute: (route: string | null) => void;
  selectedStop?: string | null;
  setSelectedStop?: (stop: string | null) => void;
  setSelectedAgencySlug?: (slug: string | null) => void;
  setQuery: (q: string) => void;
  setSearchFocused?: (focused: boolean) => void;
  saveRecentSearch: (q: string) => void;
  displayForRouteKey: (key: string) => RouteListDisplay;
  /** Highlight the hovered result's route on the map (null on leave). */
  onRouteHover?: (key: string | null) => void;
  hasMoreResults?: boolean;
  onShowMoreResults?: () => void;
  /** Index results for agencies not loaded are still coming: hold the no-matches line until they are in. */
  searchPending?: boolean;
  /** The line when nothing matches; the map's says the search covers the networks near it (CIV-2001: Studio's doesn't). */
  emptyText?: string;
}

export const SearchResultsList: React.FC<SearchResultsListProps> = ({
  query,
  areaResults = [],
  onSelectArea,
  displayAgencyGroups,
  displayRouteResults,
  displayStopResults = [],
  agencySections,
  routeSections,
  stopSections,
  routesFirst,
  agencyResultsHeadLabel,
  routeResultsHeadLabel,
  stopResultsHeadLabel = '',
  matchedAgencyGroups,
  selectedRoute,
  setSelectedRoute,
  selectedStop = null,
  setSelectedStop,
  setSelectedAgencySlug,
  setQuery,
  setSearchFocused,
  saveRecentSearch,
  displayForRouteKey,
  onRouteHover,
  hasMoreResults = false,
  onShowMoreResults,
  searchPending = false,
  emptyText = NO_SEARCH_MATCHES_NEAR_MAP,
}) => {
  const areaBlock = areaResults.length > 0 && onSelectArea ? (
    <SearchSplitList
      headLabel={searchGroupHeadLabel('areas', areaResults.length)}
      inView={areaResults}
      elsewhere={[]}
      itemKey={(a: AreaSearchResult) => a.slug}
      renderItem={(a: AreaSearchResult) => (
        <RouteListRow
          shortName={a.name}
          variant="spaced"
          onClick={() => {
            saveRecentSearch(query);
            setQuery('');
            setSearchFocused?.(false);
            onSelectArea(a);
          }}
          right={(
            <span className={`${LIST_ROW_DIM} shrink-0 ml-2 text-right`}>
              {countOf(a.agencyCount, 'agency', 'agencies')}
            </span>
          )}
        />
      )}
    />
  ) : null;

  const agencyBlock = displayAgencyGroups.length > 0 && setSelectedAgencySlug ? (
    <SearchSplitList
      headLabel={agencyResultsHeadLabel}
      inView={agencySections.inView}
      elsewhere={agencySections.elsewhere}
      itemKey={(g: AgencySearchGroup) => g.key}
      renderItem={(g: AgencySearchGroup) => {
        const { primary, secondary } = agencyNames({ name: g.name, cities: g.cities, displayArea: g.displayArea, nameQualifier: g.nameQualifier }).list;
        // "Agency · place", as every agency list writes it (CIV-971).
        return (
          <ListRow
            variant="spaced"
            onClick={() => {
              setSelectedAgencySlug?.(g.slug);
              setQuery('');
              setSearchFocused?.(false);
            }}
          >
            {/* One line: a long place ends in "…" and the full name shows on hover. */}
            <p className={`${LIST_ROW_PRIMARY} truncate min-w-0 text-left`} title={g.name}>
              <AgencyName primary={primary} secondary={secondary} />
            </p>
          </ListRow>
        );
      }}
    />
  ) : null;

  const routeBlock = displayRouteResults.length > 0 ? (
    <SearchSplitList
      headLabel={routeResultsHeadLabel}
      inView={routeSections.inView}
      elsewhere={routeSections.elsewhere}
      itemKey={(r: RouteSearchResult) => r.key}
      renderItem={(r: RouteSearchResult) => {
        const labels = { shortName: r.label.primary, name: r.label.secondary };
        const name = r.variantCount && r.variantCount > 1
          ? `${labels.name ? `${labels.name} · ` : ''}${r.variantCount} variants`
          : labels.name;
        return (
          <RouteListRow
            shortName={labels.shortName}
            name={name}
            stacked
            selected={selectedRoute === r.key}
            variant="spaced"
            onHoverChange={onRouteHover && !r.backOn ? (h => onRouteHover(h ? r.key : null)) : undefined}
            onClick={() => {
              onRouteHover?.(null);
              saveRecentSearch(query);
              setQuery('');
              setSearchFocused?.(false);
              // A stopped route has no line or card: its agency's card opens (CIV-6292).
              if (r.backOn) setSelectedAgencySlug?.(splitRouteKey(r.key).agencySlug);
              else setSelectedRoute(selectedRoute === r.key ? null : r.key);
            }}
            right={(() => {
              if (r.backOn) return stoppedRouteRight(r.agencyName || '', r.backOn);
              const display = displayForRouteKey(r.key);
              return routeRowRight(r.agencyName || '', display.headway, true, display.limited, display.sharedHeadway, display.noRegular, display.compare, display.edgeText, display.colorHeadway, display);
            })()}
          />
        );
      }}
    />
  ) : null;

  const stopBlock = displayStopResults.length > 0 && stopSections && setSelectedStop ? (
    <SearchSplitList
      headLabel={stopResultsHeadLabel}
      inView={stopSections.inView}
      elsewhere={stopSections.elsewhere}
      itemKey={(s: StopSearchResult) => s.key}
      renderItem={(s: StopSearchResult) => {
        const name = `${nameCase(s.stopName, 'stop')}${s.direction ? ` — ${s.direction}` : ''}`;
        return (
          <ListRow
            variant="spaced"
            selected={selectedStop === s.key}
            className="items-start gap-3"
            onClick={() => {
              saveRecentSearch(query);
              setQuery('');
              setSearchFocused?.(false);
              setSelectedStop(s.key);
            }}
          >
            <div className="min-w-0 flex-1">
              <p className={`${LIST_ROW_PRIMARY} line-clamp-2 leading-snug ${selectedStop === s.key ? SELECTION_ACTIVE_TEXT : ''} break-words`} title={name}>{name}</p>
              {s.stopCode && <p className={`${LIST_ROW_DIM} truncate mt-0.5`}>Stop {s.stopCode}</p>}
            </div>
            <div className="flex flex-col items-end text-right ml-2 shrink-0 min-w-0 max-w-[34%]">
              {s.routes.length > 0 && (
                // The routes and agency in the route rows' right-hand style (CIV-971).
                <span className={`${LIST_ROW_DIM} truncate max-w-full`}>
                  {routesShortLabel(s.routes)}
                </span>
              )}
              <span className={`${LIST_ROW_DIM} truncate max-w-full`}>
                {agencyNames(s.agencyName || '').name}
              </span>
            </div>
          </ListRow>
        );
      }}
    />
  ) : null;

  const noResults =
    !areaBlock &&
    displayAgencyGroups.length === 0 &&
    displayRouteResults.length === 0 &&
    displayStopResults.length === 0;

  // CIV-7391: what a screen reader is told, in the words already on screen: each list's heading, or that nothing matched.
  const announcement = noResults
    ? (searchPending ? '' : emptyText)
    : [
      areaBlock && searchGroupHeadLabel('areas', areaResults.length),
      agencyBlock && agencyResultsHeadLabel,
      routeBlock && routeResultsHeadLabel,
      stopBlock && stopResultsHeadLabel,
    ].filter(Boolean).join(', ');

  return (
    <div {...SEARCH_RESULTS_PROPS} className="-mx-4 mb-4 flex flex-col gap-5">
      <SearchAnnouncement text={announcement} />
      {noResults ? (
        // Stops and agencies are searched everywhere, so with nothing found the only miss can be a route outside the
        // loaded map area (CIV-959 gap 6).
        searchPending ? null : <PanelEmpty>{emptyText}</PanelEmpty>
      ) : routesFirst ? (
        <>
          {areaBlock}
          {routeBlock && <div className={areaBlock ? 'pt-3' : undefined}>{routeBlock}</div>}
          {stopBlock && <div className="pt-3">{stopBlock}</div>}
          {agencyBlock && <div className="pt-3">{agencyBlock}</div>}
        </>
      ) : (
        <>
          {areaBlock}
          {agencyBlock && <div className={areaBlock ? 'pt-3' : undefined}>{agencyBlock}</div>}
          {routeBlock && <div className="pt-3">{routeBlock}</div>}
          {stopBlock && <div className="pt-3">{stopBlock}</div>}
        </>
      )}
      {hasMoreResults && onShowMoreResults && (
        <button
          type="button"
          // #2098: pressing the button would take focus from the search box, whose blur timer then closes the results
          // before the click lands; keeping focus in the box leaves them open to show more.
          onMouseDown={e => e.preventDefault()}
          onClick={onShowMoreResults}
          className={`mx-4 mt-2 rounded-lg bg-[var(--bg-btn-hover)] px-3 py-2 text-xs font-black text-[var(--text-secondary)] hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
        >
          {SHOW_MORE_RESULTS_LABEL}
        </button>
      )}
    </div>
  );
};
