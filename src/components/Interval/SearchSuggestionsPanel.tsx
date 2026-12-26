import React from 'react';
import { HOVER_TRANSITION, LIST_ROW_DIM, PANEL_SECTION_HEAD } from '../../styles';
import { SEARCH_RESULTS_PROPS } from '../../utils/searchRegion';
import Panel, { PanelBody } from '../ui/Panel';
import { routeLabels } from '../../../shared/format';
import { agencyNames } from '../../../shared/agencyName';
import { splitRouteKey } from '../../../shared/routeKey';
import type { RouteLabel } from '../../../shared/routeFacts';
import RouteListRow from '../RouteListRow';
import { compareSideListText, listEdgeText, routeListHeadwayText, routeListNoNumberText, type ListRangeFlags, type RouteListDisplay } from '../../../shared/effectiveHeadway';
import ListRow from '../ui/ListRow';
import PanelEmpty from '../ui/PanelEmpty';
import { CardDivider, HeadwayBadge, LimitedBadge } from './cardUi';
import { stoppedRouteText, LIMITED_SERVICE_LABEL, NO_ROUTE_SUGGESTIONS, CLEAR_LABEL } from '../../../shared/noticeCopy';
import { HEADWAY_NO_SERVICE_FROM } from '../../../shared/rules/limits';

// Reusable/helper interfaces for route snippets
export interface RecentRoute {
  key: string;
  /** The feed's raw route_type, when known (lets a numeric id hide the same way as on the agency page). */
  routeType?: number;
  shortName: string;
  /** What the row shows (route facts' label, CIV-984). Missing only on a recent saved by an older build. */
  label?: RouteLabel;
  longName: string | null;
  agencyName: string;
}

export interface SuggestedRoute {
  key: string;
  routeType?: number;
  shortName: string;
  /** What the row shows (route facts' label, CIV-984); shortName is only the route's identity. */
  label: RouteLabel;
  longName: string | null;
  agencyName: string;
  headway?: number | null;
  limited?: boolean;
  noRegular?: boolean;
  /** CIV-6775: the card's trips in place of "Irregular" (routeListDisplay). */
  tripsText?: string;
  /** Lower end of a shared-stretch range (display only). */
  sharedHeadway?: number;
  /** CIV-2909: a range wider than 4x shown because its slow line has its own number. */
  wideRange?: true;
  edgeText?: string;
  /** CIV-1447: the number the dot is coloured by, where slower than `headway` (routeListDisplay). */
  colorHeadway?: number;
}

interface SearchSuggestionsPanelProps {
  recentSearches: string[];
  clearRecentSearches: () => void;
  setQuery: (q: string) => void;
  recentlyViewed: RecentRoute[];
  suggestedRoutes: SuggestedRoute[];
  pickRoute: (key: string) => void;
  displayForRouteKey: (key: string) => RouteListDisplay;
}

/** A label's bold and lighter parts for a list row. */
const rowParts = (label: RouteLabel) => ({ shortName: label.primary, name: label.secondary });

/**
 * A recent route's label. One saved by an older build has no label: it is built from what that build stored (its
 * `labelShortName` when it has one), as the list did then.
 */
function recentRouteLabel(r: RecentRoute & { labelShortName?: string }): RouteLabel {
  return r.label ?? routeLabels({ shortName: r.labelShortName ?? r.shortName, longName: r.longName, routeType: r.routeType, agencySlug: splitRouteKey(r.key).agencySlug, agencyName: r.agencyName });
}

/** The dot between an agency and its frequency in a suggestion's second line. */
const SEP = <span className="text-[var(--text-dim)] font-normal"> · </span>;
/** The same dot before Compare's side B, on B's own line (CIV-6954): the space before it is where the line breaks. */
const SEP_LEAD = <span className="text-[var(--text-dim)] font-normal">·{'\u00a0'}</span>;

/** The row's agency and value on their own line under the route's name. */
const STACKED_RIGHT = 'block max-w-full mt-1 ml-0 text-left';

/** CIV-6292: "MiWay · Not running, back Jan 4", for a route out for a break. */
export const stoppedRouteRight = (agencyName: string, backOn: string) => (
  <span className={`${LIST_ROW_DIM} ${STACKED_RIGHT}`}>{agencyNames(agencyName).name}{SEP}{stoppedRouteText(backOn)}</span>
);

export function routeRowRight(agencyName: string, headway?: number | null, stacked = false, limited = false, sharedHeadway?: number | null, noRegular = false, compare?: RouteListDisplay['compare'], edgeText?: string, colorHeadway?: number, /** CIV-2909, CIV-2967: how the range is read */ range: ListRangeFlags & Pick<RouteListDisplay, 'tripsText'> = {}) {
  const agency = agencyNames(agencyName).name;
  // #1292: on its own line (stacked) a long value wraps to a second line instead of being cut off: "every 9 min from…"
  // hid the time that explains it. Beside the name (not stacked) the row keeps its one-line truncation.
  const layout = stacked
    ? STACKED_RIGHT
    : 'min-w-0 max-w-[34%] truncate shrink-0 ml-2 text-right whitespace-nowrap';
  // Compare (CIV-844): both maps' readings, "A every 3 · B every 4", each with its own tier dot.
  if (compare) {
    const sides = (['A', 'B'] as const)
      .map(side => ({ side, text: compareSideListText(side, compare[side]), headway: compare[side].headway != null && compare[side].headway! < HEADWAY_NO_SERVICE_FROM ? compare[side].headway : null, colorHeadway: compare[side].colorHeadway }))
      .filter((s): s is { side: 'A' | 'B'; text: string; headway: number | null; colorHeadway: number | undefined } => s.text != null);
    if (sides.length > 0) {
      return (
        <span className={`${LIST_ROW_DIM} ${layout}`}>
          {agency}
          {sides.map(({ side, text, headway: h, colorHeadway: c }, i) => (
            <React.Fragment key={side}>
              {i === 0 ? SEP : ' '}
              {h != null ? <HeadwayBadge secondLine lead={i > 0 && SEP_LEAD} headway={h} colorHeadway={c} label={text} /> : <LimitedBadge secondLine lead={i > 0 && SEP_LEAD} label={text} />}
            </React.Fragment>
          ))}
        </span>
      );
    }
  }
  if (headway != null && headway < HEADWAY_NO_SERVICE_FROM) {
    return (
      <span className={`${LIST_ROW_DIM} ${layout}`}>
        {agency}
        {SEP}
        <HeadwayBadge secondLine headway={headway} colorHeadway={colorHeadway} label={listEdgeText(edgeText, range.estimated) ?? routeListHeadwayText(headway, sharedHeadway, false, range)} />
      </span>
    );
  }
  if (limited || noRegular) {
    return (
      <span className={`${LIST_ROW_DIM} ${layout}`}>
        {agency}
        {SEP}
        <LimitedBadge secondLine label={noRegular ? routeListNoNumberText(range) : LIMITED_SERVICE_LABEL} />
      </span>
    );
  }
  return (
    <span className={`${LIST_ROW_DIM} ${layout}`}>{agency}</span>
  );
}

export const SearchSuggestionsPanel: React.FC<SearchSuggestionsPanelProps> = ({
  recentSearches,
  clearRecentSearches,
  setQuery,
  recentlyViewed,
  suggestedRoutes,
  pickRoute,
  displayForRouteKey,
}) => {
  return (
    // The sidebar caps its height to the space below the search bar (above the bottom pills);
    // the panel shrinks to that cap and its list scrolls inside it instead of running off screen.
    <Panel {...SEARCH_RESULTS_PROPS} className="min-h-0" data-testid="search-suggestions-panel">
      <PanelBody className="overscroll-contain" data-testid="search-suggestions-scroll">
      {recentSearches.length > 0 && (
        <>
          <div className={`flex items-center justify-between ${PANEL_SECTION_HEAD}`}>
            <span>Recent searches</span>
            <button
              onClick={clearRecentSearches}
              className={`text-xs font-bold text-[var(--text-muted)] hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
            >
              {CLEAR_LABEL}
            </button>
          </div>
          <div>
            {recentSearches.map((s, i) => (
              <ListRow
                key={i}
                onClick={() => setQuery(s)}
                className="border-b-0"
              >
                <span className={`text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] ${HOVER_TRANSITION} leading-tight`}>{s}</span>
                <span className="text-xs text-[var(--text-dim)] font-mono">↵</span>
              </ListRow>
            ))}
          </div>
        </>
      )}

      <>
          {recentlyViewed.length > 0 && (
            <>
              {recentSearches.length > 0 && <CardDivider className="mx-4" />}
              <div className={PANEL_SECTION_HEAD}>
                Recent routes
              </div>
              <div>
                {recentlyViewed.map((r) => {
                  const labels = rowParts(recentRouteLabel(r));
                  return (
                    <RouteListRow
                      key={r.key}
                      shortName={labels.shortName}
                      name={labels.name}
                      right={(() => {
                        const display = displayForRouteKey(r.key);
                        return routeRowRight(r.agencyName, display.headway, true, display.limited, display.sharedHeadway, display.noRegular, display.compare, display.edgeText, display.colorHeadway, display);
                      })()}
                      stacked
                      onClick={() => pickRoute(r.key)}
                    />
                  );
                })}
              </div>
            </>
          )}
          {suggestedRoutes.length > 0 && (
            <>
              {(recentSearches.length > 0 || recentlyViewed.length > 0) && <CardDivider className="mx-4" />}
              <div className={PANEL_SECTION_HEAD}>
                Suggested routes
              </div>
              <div>
                {suggestedRoutes.map((r) => {
                  const labels = rowParts(r.label);
                  return (
                    <RouteListRow
                      key={r.key}
                      shortName={labels.shortName}
                      name={labels.name}
                      right={routeRowRight(r.agencyName, r.headway, true, r.limited, r.sharedHeadway, r.noRegular, displayForRouteKey(r.key).compare, r.edgeText, r.colorHeadway, r)}
                      stacked
                      onClick={() => pickRoute(r.key)}
                    />
                  );
                })}
              </div>
            </>
          )}
          {recentSearches.length === 0 && recentlyViewed.length === 0 && suggestedRoutes.length === 0 && (
            <PanelEmpty>{NO_ROUTE_SUGGESTIONS}</PanelEmpty>
          )}
      </>
      </PanelBody>
    </Panel>
  );
};
