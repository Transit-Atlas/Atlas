import React, { useCallback, useMemo, useRef, useState } from 'react';
import { distinctAgencyNames } from '../../../shared/agencyName';
import { useIntervalStats } from '../../hooks/useIntervalStats';
import { MapAttribution } from '../../components/Interval/MapAttribution';
import { contextLayerAvailable } from '../../components/Interval/map/useContextLayer';
import type { ContextMetric } from '../../utils/contextLayer';
import { MapErrorsPill } from '../../components/Interval/MapErrorsPill';
import { HOVER_TRANSITION, MAP_BADGE, MAP_PILL_HEIGHT, MAP_BADGE_COUNT, MAP_BADGE_LABEL, MAP_COUNTS_COMPARE_SLOT, MAP_COUNTS_PHONE_SLOT, MAP_FOOTER_NOTICE_SLOT, MAP_FOOTER_RIGHT_SLOT, MAP_FOOTER_ROW_COMPARE_SLOT, MAP_FOOTER_ROW_SLOT, TRANSITION_SLOW, Z_PANEL } from '../../styles';
import type { Agency } from '../../App';
import { countOf, plural } from '../../../shared/overflowText';
import { useLiveVehiclesMapOverlay } from '../../context/LiveVehiclesMapOverlay';
import { MASSDOT_CREDITED_SLUGS } from '../../../shared/liveArchiveFeeds';
import { agencyCredits, viewFeedCredits } from '../../../shared/agencyCredits';
import { focusSource } from '../../utils/sourcesFocus';
import { type FrequentServiceFrequency } from '../../../shared/frequentService';
import { type NightServiceFrequency } from '../../../shared/nightService';
import ResearchLegend from '../../components/Interval/ResearchLegend';
import { usePageMapOverlay } from '../../context/PageMapOverlay';
import Announcement from '../../components/ui/Announcement';
import Spinner from '../../components/ui/Spinner';
import { liveUnableToLoadPill, loadingText, ON_DEMAND_AREAS_FAILED, networksFailedHint, networksFailedText, networksLoadingText, noRoutesMatchText, AGENCIES_IN_VIEW_LABEL, ROUTES_IN_VIEW_LABEL } from '../../../shared/noticeCopy';
import { useLiveFeedsDown } from '../../context/LiveVehiclesMapOverlay';
import { LiveStatusPill } from '../live/components/LiveStatusPill';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useRetrySeconds } from '../../hooks/useRetrySeconds';
import { countText, percentText } from '../../../shared/numberText';
import type { IntervalProps } from './intervalProps';
import { useResearchCounts } from './useMapViewState';

export function MapFooterRow({ footerRowRef, compareActive, contextMetric, contextYear, liveOverlay, agencies, drawnAgencySlugs, onInfoOpen, countsRowShown, isLoading, isTilesLoading, isBasemapLoading, onDemandFailedInFooter, stats, researchCounts, researchEmptyNotice, filtersEmptyShown = false, failedSlugs, phoneErrorsInRow, loadedCount, requestedCount, listedMapErrors, setListedMapErrors, phoneMapErrors, frequentServiceView, frequentServiceFrequency, nightServiceView, nightServiceFrequency, countsReady, showMapContext, mapContextRouteCount, mapContextAgencyCount, mapContextOpen, mapContextView, setMapContextView, setMapContextOpen, showMatchPercentage }: {
  footerRowRef: React.RefObject<HTMLDivElement | null>;
  compareActive: boolean;
  contextMetric: ContextMetric | null;
  contextYear: number | null;
  liveOverlay: ReturnType<typeof useLiveVehiclesMapOverlay>['overlay'];
  agencies: Agency[];
  drawnAgencySlugs: string[];
  onInfoOpen: IntervalProps['onInfoOpen'];
  countsRowShown: boolean;
  isLoading: boolean;
  isTilesLoading: boolean;
  isBasemapLoading: boolean;
  onDemandFailedInFooter: boolean;
  stats: ReturnType<typeof useIntervalStats>['stats'];
  researchCounts: ReturnType<typeof useResearchCounts>['researchCounts'];
  researchEmptyNotice: ReturnType<typeof useResearchCounts>['researchEmptyNotice'];
  /** CIV-5801: N147 is on the map, so the phones' N39 line stays away. */
  filtersEmptyShown?: boolean;
  failedSlugs: Set<string>;
  phoneErrorsInRow: boolean;
  loadedCount: number;
  requestedCount: number;
  listedMapErrors: string[] | null;
  setListedMapErrors: (errors: string[] | null) => void;
  phoneMapErrors: string[];
  frequentServiceView: boolean;
  frequentServiceFrequency: FrequentServiceFrequency;
  nightServiceView: boolean;
  nightServiceFrequency: NightServiceFrequency;
  countsReady: boolean;
  showMapContext: boolean;
  mapContextRouteCount: number | null;
  mapContextAgencyCount: number | null;
  mapContextOpen: boolean;
  mapContextView: 'agencies' | 'routes';
  setMapContextView: (view: 'agencies' | 'routes') => void;
  setMapContextOpen: (open: boolean) => void;
  showMatchPercentage: boolean;
}) {
  // Escape closes the "In view" list and goes back to the count that opened it, as the filter menus do (CIV-8040).
  const routesInViewRef = useRef<HTMLButtonElement>(null);
  const agenciesInViewRef = useRef<HTMLButtonElement>(null);
  useEscapeKey(() => {
    setMapContextOpen(false);
    (mapContextView === 'routes' ? routesInViewRef : agenciesInViewRef).current?.focus();
  }, showMapContext && mapContextOpen);
  // CIV-1768: Live's next try while every Live feed in view is down, counted down in the loading pill's spot.
  const { retryAt: liveRetryAt, feeds: liveFeeds, listOpen: liveListOpen, setListOpen: setLiveListOpen } = useLiveFeedsDown();
  const liveRetrySeconds = useRetrySeconds(liveRetryAt);
  // CIV-2084: Live's status pill (Live / Delayed / Unavailable) holds the row while Live has agencies in view.
  const liveStatusOn = !!liveFeeds?.length;
  /** CIV-1768's "Unable to load · Retrying" badge, only when no status pill has taken its job. */
  const liveDownBadge = liveRetrySeconds != null && !liveStatusOn;
  const liveStatusPill = liveStatusOn && <LiveStatusPill feeds={liveFeeds!} open={liveListOpen} onToggle={() => setLiveListOpen(!liveListOpen)} />;
  // CIV-461: the agencies in view whose data licence requires credit, for the map's attribution pill.
  const openCreditSource = useCallback((slug: string | null, onMap?: readonly string[]) => { focusSource(slug, onMap ?? null); onInfoOpen?.('sources'); }, [onInfoOpen]);
  // CIV-5308: Live's vehicles on screen are credited too (Brampton Transit's CC BY), not only the schedules drawn.
  const liveVehicleSlugs = [...new Set(liveOverlay?.vehicles.map(v => v.agencySlug) ?? [])].sort().join(',');
  const creditSlugs = useMemo(() => {
    const live = liveVehicleSlugs ? liveVehicleSlugs.split(',') : [];
    return live.length ? [...new Set([...drawnAgencySlugs, ...live])] : drawnAgencySlugs;
  }, [drawnAgencySlugs, liveVehicleSlugs]);
  const viewCredits = useMemo(() => agencyCredits(agencies, creditSlugs).filter(c => c.byLicence !== false), [agencies, creditSlugs]);
  const viewFeeds = useMemo(() => viewFeedCredits(agencies, drawnAgencySlugs), [agencies, drawnAgencySlugs]);
  // A page's pill (Studio's "Data up to") takes the loading pill's spot once nothing is loading.
  const pageMapOverlay = usePageMapOverlay();
  const pagePill = pageMapOverlay.overlay?.statusPill ?? null;
  const pagePillOn = !pageMapOverlay.pageLoading && !!pagePill && !(isLoading || isTilesLoading || isBasemapLoading || liveDownBadge);
  // CIV-5999: in Studio's Live the status pill leads the page's own pills, so Views stays by the locate-me button; everywhere else it holds the row.
  const liveStatusInRow = liveStatusOn && !pagePillOn && !pageMapOverlay.pageLoading;
  const liveRowOn = liveStatusInRow || liveDownBadge;
  // CIV-3216: a page still loading its code (Studio's cold open) shows its words in the same loading pill.
  const pageLoading = pageMapOverlay.pageLoading;
  // The load-error hint's names: short names, told apart where two agencies share one (#1245).
  const hintNames = useMemo(() => distinctAgencyNames(agencies), [agencies]);
  // CIV-2947: the failed agencies, one line each in the existing words ("TTC couldn't load."), for the pill's list.
  const failedAgencyLines = useMemo(() => [...failedSlugs].map(slug => networksFailedHint([hintNames.get(slug) ?? slug])), [failedSlugs, hintNames]);
  return (
      // On sm and up the bottom-left pills and the bottom-right counts share one row, so the pills
      // (and the analytics prompt, their last pill) wrap upward before they reach the counts (#999).
      // Phones drop the wrapper (contents) and keep each group's own position. No z-index here, so
      // the pills keep their own layer and the What's new panel still opens above the header.
      <div ref={footerRowRef} className={compareActive ? MAP_FOOTER_ROW_COMPARE_SLOT : MAP_FOOTER_ROW_SLOT}>
      <MapAttribution contextLayerOn={contextLayerAvailable() && contextMetric !== null} contextYear={contextYear} massDotOn={!!liveOverlay?.vehicles.some(v => MASSDOT_CREDITED_SLUGS.has(v.agencySlug))} agencyCredits={viewCredits} feedCredits={viewFeeds} onCreditOpen={openCreditSource} />

      {/* The notice, then the counts: one group at the row's right end, so the notice sits beside the loading pill.
          It is its own overlay and never fades with the counts, since nothing may hide it (CIV-50). */}
      <div className={MAP_FOOTER_RIGHT_SLOT}>
      {/* A page's pill (Studio's "Data up to") in the loading pill's own slot; the counts row beside it stays hidden in a page,
          and takes no room there, so the pill ends where the loading pill does (CIV-1961, Ryan: "Look at this too it's not aligned").
          The same for a page's loading words (CIV-4705): the hidden counts row pushed Studio's "Loading TTC…" ~120px left. */}
      {pageLoading && !((countsRowShown || liveRowOn) && (isLoading || isTilesLoading || isBasemapLoading || liveDownBadge)) && (
        <div data-map-overlay="counts" className={`${MAP_COUNTS_PHONE_SLOT} ${Z_PANEL} shrink-0 flex gap-2 pointer-events-auto`}>
          <MapLoadingPill label={pageLoading} />
        </div>
      )}
      {pagePillOn && (
        // CIV-1961 (Ryan: "Why does it show the hand cursor when i hover over this"): the pill takes the pointer, as the counts row
        // does, so the map under it no longer shows its hand cursor through it.
        <div data-map-overlay="counts" className={`${MAP_COUNTS_PHONE_SLOT} ${Z_PANEL} shrink-0 flex gap-2 pointer-events-auto`}>{liveStatusPill}{pagePill}</div>
      )}
      {onDemandFailedInFooter && (
        <div data-map-overlay="notice" className={`${MAP_FOOTER_NOTICE_SLOT} ${Z_PANEL}`}>
          <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT} px-3 py-1.5 text-xs text-[var(--text-muted)]`} role="alert">{ON_DEMAND_AREAS_FAILED}</div>
        </div>
      )}
      {((stats && (stats.total > 0 || !isLoading)) || researchCounts || researchEmptyNotice || isLoading || isTilesLoading || isBasemapLoading || failedSlugs.size > 0 || phoneErrorsInRow || liveRowOn) && (
        // An error never fades (CIV-50): with the phone's "Error" pill in the row, or Live's "Unable to load", the row stays.
        <div data-map-overlay="counts" className={`${MAP_COUNTS_PHONE_SLOT} ${compareActive ? MAP_COUNTS_COMPARE_SLOT : ''} ${Z_PANEL} shrink-0 flex gap-2 transition-all ${TRANSITION_SLOW} ${countsRowShown || liveRowOn ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'} ${(pagePill || pageLoading) && !(countsRowShown || liveRowOn) ? 'hidden' : ''}`}>
          {/* CIV-2084 (Ryan picked 1): Live's status pill, where CIV-1768's "Unable to load · Retrying in 12s" was; the
              countdown is in its hover when the feeds are down. */}
          {liveStatusInRow && liveStatusPill}
          {(isLoading || isTilesLoading || isBasemapLoading || liveDownBadge) && (
            <MapLoadingPill down={liveDownBadge} label={liveDownBadge ? liveUnableToLoadPill(liveRetrySeconds!) : isLoading ? networksLoadingText(loadedCount, requestedCount) : loadingText('map')} />
          )}
          {/* Live hides the counts: the row shows only Live's pill. */}
          {(countsRowShown || !liveRowOn) && (<>
          {/* Phones (CIV-1057): right of the loading pill, in its spot when there is none. */}
          {phoneErrorsInRow && (
            <MapErrorsPill
              open={!!listedMapErrors}
              messages={phoneMapErrors}
              onToggle={() => setListedMapErrors(listedMapErrors ? null : phoneMapErrors)}
            />
          )}
          {failedSlugs.size > 0 && <Announcement text={networksFailedText(failedSlugs.size)} />}
          {failedSlugs.size > 0 && (
            // CIV-2947 (Ryan, 2026-11-25: "1"): the short count stays; a tap lists which agencies, one line each in the
            // map errors card the phone "Error" pill opens (MapErrorsPanel), so phones, which show no hover title, get them too.
            <button
              type="button"
              aria-expanded={!!listedMapErrors && listedMapErrors === failedAgencyLines}
              onClick={() => setListedMapErrors(listedMapErrors === failedAgencyLines ? null : failedAgencyLines)}
              data-map-errors-pill
              className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}
              title={networksFailedHint([...failedSlugs].map(slug => hintNames.get(slug) ?? slug))}
            >
              <span className={MAP_BADGE_LABEL}>
                {networksFailedText(failedSlugs.size)}
              </span>
            </button>
          )}
          {/* Research modes (Night, Frequent Service): their own whole-route and agency counts, then the colour key, in the same pills. */}
          {researchCounts && (
            <div className="hidden sm:flex gap-2">
              <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}>
                <span className={MAP_BADGE_COUNT}>{countText(researchCounts.routes)}</span>
                <span className={MAP_BADGE_LABEL}>{plural(researchCounts.routes, 'route')}</span>
              </div>
              <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}>
                <span className={MAP_BADGE_COUNT}>{countText(researchCounts.agencies)}</span>
                <span className={MAP_BADGE_LABEL}>{plural(researchCounts.agencies, 'agency', 'agencies')}</span>
              </div>
            </div>
          )}
          {researchEmptyNotice && (
            <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}><span className={MAP_BADGE_LABEL}>{researchEmptyNotice}</span></div>
          )}
          {/* No key in the Night mode: every line is the same colour and width (Ryan, CIV-1070). */}
          {frequentServiceView && <ResearchLegend view="frequent" frequentFrequency={frequentServiceFrequency} />}
          {/* CIV-1329: the night grades' three shades. */}
          {nightServiceView && <ResearchLegend view="night" frequentFrequency={frequentServiceFrequency} nightFrequency={nightServiceFrequency} />}
          {/* N39: phones hide the counts, so a view the filters leave empty says so there. */}
          {!compareActive && !nightServiceView && !frequentServiceView && !filtersEmptyShown && stats && countsReady
            && (showMapContext ? (mapContextRouteCount ?? 0) : stats.matching) === 0 && (
            <div className={`sm:hidden ${MAP_BADGE} ${MAP_PILL_HEIGHT}`}><span className={MAP_BADGE_LABEL}>{noRoutesMatchText()}</span></div>
          )}
          {/* The routes drawn on the map, with the panel or without it (CIV-8041); they wait for the agency data too. */}
          {!compareActive && !nightServiceView && !frequentServiceView && stats && countsReady && mapContextRouteCount != null && (
              <div className="hidden sm:flex gap-2">
                <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}>
                  {showMapContext ? (
                    <button
                      ref={routesInViewRef}
                      type="button"
                      onClick={() => { setMapContextView('routes'); setMapContextOpen(true); }}
                      aria-label={`${countOf(mapContextRouteCount ?? 0, 'route')} in view`}
                      aria-expanded={mapContextOpen && mapContextView === 'routes'}
                      title={ROUTES_IN_VIEW_LABEL}
                      className={`flex items-center gap-1.5 hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
                    >
                      <span className={MAP_BADGE_COUNT}>{countText(mapContextRouteCount ?? 0)}</span>
                      {' '}
                      <span className={MAP_BADGE_LABEL}>{plural(mapContextRouteCount ?? 0, 'route')}</span>
                    </button>
                  ) : (
                    <>
                      <span className={MAP_BADGE_COUNT}>{countText(mapContextRouteCount)}</span>
                      <span className={MAP_BADGE_LABEL}>{plural(mapContextRouteCount, 'route')}</span>
                    </>
                  )}
                </div>
                {showMapContext && (
                  <button
                    ref={agenciesInViewRef}
                    type="button"
                    onClick={() => { setMapContextView('agencies'); setMapContextOpen(true); }}
                    aria-label={`${countOf(mapContextAgencyCount ?? 0, 'agency', 'agencies')} in view`}
                    aria-expanded={mapContextOpen && mapContextView === 'agencies'}
                    title={AGENCIES_IN_VIEW_LABEL}
                    className={`${MAP_BADGE} ${MAP_PILL_HEIGHT} hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
                  >
                    <span className={MAP_BADGE_COUNT}>{countText(mapContextAgencyCount ?? 0)}</span>
                    {' '}
                    <span className={MAP_BADGE_LABEL}>{plural(mapContextAgencyCount ?? 0, 'agency', 'agencies')}</span>
                  </button>
                )}
                {showMatchPercentage && !isLoading && (
                  <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}>
                    <span className={MAP_BADGE_COUNT}>
                      {percentText(stats.total > 0 ? stats.matching / stats.total : 0)}
                    </span>
                    <span className={MAP_BADGE_LABEL}>match</span>
                  </div>
                )}
            </div>
          )}
          </>)}
        </div>
      )}
      </div>
      </div>
  );
}

/** The map's loading pill, bottom right: the one design every loading map shows, a page's cold open too (CIV-3216).
 *  `down`: Live's "Unable to load" badge in the same spot, without the spinner. */
function MapLoadingPill({ label, down = false }: { label: string; down?: boolean }) {
  // CIV-7391: read out once, not again at every step of the count.
  const [spoken, setSpoken] = useState(label);
  const words = (text: string) => text.replace(/\d+ \w+/g, '');
  if (words(label) !== words(spoken)) setSpoken(label);
  return (
    <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`}>
      {!down && <Spinner />}
      <span className={MAP_BADGE_LABEL} aria-hidden>{label}</span>
      <Announcement text={spoken} />
    </div>
  );
}
