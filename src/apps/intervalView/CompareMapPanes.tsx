import { useIntervalStats, type ViewportBounds, type TimePeriod, type DayType } from '../../hooks/useIntervalStats';
import { MapCanvas } from '../../components/Interval/MapCanvas';
import { Z_PANEL_RAISED } from '../../styles';
import type * as maplibregl from 'maplibre-gl';
import { ChipRowsTogether } from '../../components/Interval/ChipMenu';
import { CompareSideBar, CompareLinkToggle, type CompareSide } from '../../components/Interval/CompareControl';
import { ModeEnter, ModeLoadingLabel, ModeSplitPane, modeFadeWhen } from '../../components/ModeTransition';
import { MAP_URL, readUrlParam } from '../../../shared/urlSchema';
import { parseUrlView } from '../../utils/regionView';
import { loadingText } from '../../../shared/noticeCopy';
import { COMPARE_DIVIDER, CompareSideSlot } from './intervalParts';
import type { IntervalProps } from './intervalProps';
import { useCompareView } from './useCompareMode';
import { useConnectionsBar } from './useRouteHandoffs';
import type { HistoryCompareSides } from '../../context/HistoryMapOverlay';
import { HistoryCompareSide } from '../history/HistoryCompareSide';

export function CompareMapPanes({ compareView, compareActive, compareA, compareB, compareSide, compareLinked, setCompareLinked, setCompareSide, sharedMapProps, compareStats, setDay, setPeriod, setPeriodNow, setMaxHeadway, filteredLayers, mapFilteredLayers, mapMaxHeadway, period, q, day, hideSpan, bustangView, matchesQuery, routesForStop, tileFilter, liveMapRoute, focusRoutes, onBoundsChange, onBoundsChangeB, onUserMoveMap, showMapContext, exportEnabled, pageView, initialMapCenter, onDemandAllowed, searchParams, setContextYear, setMapContextOpen, setMapContextAgencyCount, setMapContextRouteCount, setDrawnSlugKey, setIsTilesLoading, setIsBasemapLoading, setPhoneMapErrors, setMapA, setMapB, historyCompare = null, nowDisabled = false }: {
  compareView: ReturnType<typeof useCompareView>;
  compareActive: boolean;
  compareA: CompareSide;
  compareB: CompareSide;
  compareSide: CompareSide | null;
  compareLinked: boolean;
  setCompareLinked: (linked: boolean) => void;
  setCompareSide: (side: CompareSide | null) => void;
  sharedMapProps: Omit<React.ComponentProps<typeof MapCanvas>, 'onContextYearChange' | 'filteredLayers' | 'mapFilteredLayers' | 'maxHeadway' | 'period' | 'q' | 'liveSelectedRoute' | 'focusRoutes' | 'matchesQuery' | 'routesForStop' | 'onBoundsChange' | 'onUserMove' | 'showMapContext' | 'onMapContextOpenChange' | 'onMapContextAgencyCountChange' | 'onMapContextRouteCountChange' | 'onDrawnAgencySlugsChange' | 'day' | 'hideSpan' | 'tileFilter' | 'exportEnabled' | 'initialOnDemandSlug' | 'onTileLoadingChange' | 'onBasemapLoadingChange' | 'onMapReady' | 'pageView' | 'onPhoneErrorsChange' | 'showMapControls' | 'onRenderedRouteKeysChange' | 'secondary'>;
  compareStats: ReturnType<typeof useIntervalStats>;
  setDay: IntervalProps['setDay'];
  setPeriod: (period: TimePeriod) => void;
  /** CIV-4422: map A's Time back on Now. */
  setPeriodNow: () => void;
  setMaxHeadway: (maxHeadway: number) => void;
  filteredLayers: ReturnType<typeof useIntervalStats>['filteredLayers'];
  mapFilteredLayers: ReturnType<typeof useIntervalStats>['mapFilteredLayers'];
  mapMaxHeadway: number;
  period: TimePeriod;
  q: ReturnType<typeof useIntervalStats>['q'];
  day: DayType;
  hideSpan: boolean;
  bustangView: boolean;
  matchesQuery: ReturnType<typeof useIntervalStats>['matchesQuery'];
  routesForStop: ReturnType<typeof useIntervalStats>['routesForStop'];
  tileFilter: ReturnType<typeof useIntervalStats>['tileFilter'];
  liveMapRoute: string | null;
  focusRoutes: ReturnType<typeof useConnectionsBar>['focusRoutes'];
  onBoundsChange: (b: ViewportBounds, z?: number) => void;
  onBoundsChangeB: (b: ViewportBounds, z?: number) => void;
  onUserMoveMap: IntervalProps['onUserMoveMap'];
  showMapContext: boolean;
  exportEnabled: boolean;
  pageView: boolean;
  initialMapCenter: ReturnType<typeof parseUrlView>;
  onDemandAllowed: boolean;
  searchParams: URLSearchParams;
  setContextYear: (year: number | null) => void;
  setMapContextOpen: (open: boolean) => void;
  setMapContextAgencyCount: (count: number | null) => void;
  setMapContextRouteCount: (count: number | null) => void;
  setDrawnSlugKey: (key: string) => void;
  setIsTilesLoading: (loading: boolean) => void;
  setIsBasemapLoading: (loading: boolean) => void;
  setPhoneMapErrors: (errors: string[]) => void;
  setMapA: (map: maplibregl.Map | null) => void;
  setMapB: (map: maplibregl.Map | null) => void;
  /** CIV-4921 (dev-only History Compare): History's year on each half, with History's scrubbers in place of Compare's side bars. */
  historyCompare?: HistoryCompareSides | null;
  /** No agency open, at the centre or in view: each side's Now is greyed out. */
  nowDisabled?: boolean;
}) {
  const {
    compareTransitions, compareEntering, compareEasing, compareLeaving, compareFadeIn, compareBDrawn,
    setRenderedA, setRenderedB, shownLabelA, shownCountA, shownLabelB, shownCountB, compareSideAShown, compareSideBShown,
  } = compareView;
  // The split is on for Compare, or for History Compare (whose halves show History's years, not Compare's settings).
  const split = compareActive || historyCompare != null;
  return (
    <ChipRowsTogether>
      <div className={`absolute inset-0 flex ${split ? 'flex-col sm:flex-row gap-1 bg-[var(--text-primary)]' : ''}`}>
        {/* Map A: while Compare's split eases in, it glides to the centre of its half and resizes once at the end. */}
        <ModeSplitPane enabled anchor="center" entering={compareEntering} easing={compareEasing} leaving={compareLeaving} divider={COMPARE_DIVIDER} className="relative flex-1 min-h-0 min-w-0"
          overlay={historyCompare ? <HistoryCompareSide side="A" sides={historyCompare} /> : compareActive && (
            <CompareSideSlot side="A" className={modeFadeWhen(compareTransitions, compareSideAShown)}>
              <CompareSideBar
                side="A"
                settings={compareA}
                labelSettings={shownLabelA}
                onChange={next => { if (next.day !== day) setDay(next.day); if (next.followsNow) setPeriodNow(); else setPeriod(next.period); setMaxHeadway(next.maxHeadway); }}
                counts={shownCountA}
                nowDisabled={nowDisabled}
              />
            </CompareSideSlot>
          )}
        >
          <MapCanvas
            {...sharedMapProps}
            onContextYearChange={setContextYear}
            filteredLayers={filteredLayers}
            mapFilteredLayers={mapFilteredLayers}
            maxHeadway={mapMaxHeadway}
            period={period}
            q={q}
            liveSelectedRoute={liveMapRoute}
            focusRoutes={focusRoutes}
            matchesQuery={matchesQuery}
            routesForStop={routesForStop}
            onBoundsChange={onBoundsChange}
            onUserMove={onUserMoveMap}
            showMapContext={showMapContext}
            onMapContextOpenChange={setMapContextOpen}
            onMapContextAgencyCountChange={setMapContextAgencyCount}
            onMapContextRouteCountChange={setMapContextRouteCount}
            onDrawnAgencySlugsChange={setDrawnSlugKey}
            day={day}
            hideSpan={hideSpan && !bustangView}
            tileFilter={tileFilter}
            exportEnabled={exportEnabled && !split}
            initialOnDemandSlug={initialMapCenter || !onDemandAllowed ? null : readUrlParam(searchParams, MAP_URL.onDemand)?.split('::', 1)[0] ?? null}
            onTileLoadingChange={setIsTilesLoading}
            onBasemapLoadingChange={setIsBasemapLoading}
            onMapReady={setMapA}
            pageView={pageView}
            onPhoneErrorsChange={setPhoneMapErrors}
            showMapControls={!split}
        onRenderedRouteKeysChange={split ? setRenderedA : undefined}
          />
        </ModeSplitPane>
        {(split || compareLeaving) && (
          // Map B's half: slides in as a plain panel already showing "Loading map…"; map B is set up once it has arrived.
          // Closing, map B goes at once and its half slides back out as a plain panel (CIV-1567).
          <ModeSplitPane enabled={compareTransitions || compareLeaving} anchor="left" entering={compareEntering} easing={compareEasing} leaving={compareLeaving} divider={COMPARE_DIVIDER} className="relative flex-1 min-h-0 min-w-0"
            placeholder={<ModeLoadingLabel label={loadingText('map')} />}>
            <ModeEnter enabled={compareTransitions} ready={compareBDrawn} label={loadingText('map')}>
              <MapCanvas
            {...sharedMapProps}
                filteredLayers={compareStats.filteredLayers}
                mapFilteredLayers={compareStats.mapFilteredLayers}
                maxHeadway={compareB.maxHeadway}
                period={compareB.period}
                q={compareStats.q}
                matchesQuery={compareStats.matchesQuery}
                routesForStop={compareStats.routesForStop}
                onBoundsChange={onBoundsChangeB}
                showMapContext={false}
                day={compareB.day}
                hideSpan={hideSpan}
                tileFilter={compareStats.tileFilter}
                exportEnabled={false}
                initialOnDemandSlug={null}
                secondary
                showMapControls
                onMapReady={setMapB}
        onRenderedRouteKeysChange={setRenderedB}
              />
            {historyCompare ? <HistoryCompareSide side="B" sides={historyCompare} /> : (
            <CompareSideSlot side="B" className={modeFadeWhen(compareTransitions, compareSideBShown)}>
              <CompareSideBar
                side="B"
                // CIV-4422: the resolved side B, so on Now its chip names the period it is now (compareSide holds 'all' then).
                settings={compareB}
                labelSettings={shownLabelB}
                onChange={setCompareSide}
                counts={shownCountB}
                nowDisabled={nowDisabled}
              />
            </CompareSideSlot>
            )}
            </ModeEnter>
          </ModeSplitPane>
        )}
        {split && (
          <div data-map-overlay="compare-link" className={`absolute left-1/2 top-1/2 ${Z_PANEL_RAISED} -translate-x-1/2 -translate-y-1/2 max-sm:hidden ${compareFadeIn}`}>
            <CompareLinkToggle linked={compareLinked} onChange={setCompareLinked} />
          </div>
        )}
      </div>
    </ChipRowsTogether>
  );
}
