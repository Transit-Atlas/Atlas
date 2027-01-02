import { originVariantText } from '../../../../shared/nameCase';
import React from 'react';
import type { ShapeProperties, TimePeriod, HoveredBranch } from '../../../hooks/useIntervalStats';
import { routePatternLabel } from '../../../utils/routePattern';
import type { Agency } from '../../../App';
import type { OpenInfoFn } from '../../InfoPanel';
import { routeLabels, formatBranchLabel } from '../../../../shared/format';
import { HeadwaySparkline } from '../HeadwaySparkline';
import { isOnDemandRoute } from '../../../../shared/onDemandRoute';
import { branchHourStack, directionHourTrips, routeHourModel, stableBranchColors, stackBranches, stackHeadway } from '../../../../shared/hourChartModel';
import { getCachedAgencyGeo } from '../../../lib/agencyGeo';
import { tripTimeSeriesFor, type PublishedRunningTimes } from '../../../utils/tripTime';
import RouteCardTitle from '../../RouteCardTitle';
import {
  CardDivider,
  CardSectionLabel,
  CardHelpNotice,
  CorrectedDataNotice,
  NewScheduleDataNotice,
  SidebarCardHeaderBlock,
  SidebarCardList,
  SidebarCardShell,
  CardReportButton,
  FlaggableValue,
  type CardReportButtonHandle,
  REPORT_REASON,
  SidebarCardSection,
} from '../cardUi';
import CardDirectionRow from '../RouteDirectionRow';
import { CARD_NOTE, CARD_NOTICE, CARD_NOTICE_FOOTER } from '../../../styles';
import { FEATURES, SPARKLINE_HOURS, TIME_PERIODS } from '../../../../shared/config';
import CardFigureRow from '../CardFigureRow';
import { cardChartReadings } from '../../../../shared/routeCardHoverRows';
import { buildRouteCardModel, matchesHoveredBranch, sharedShownFigure, rowIsDrawn, rowIsHovered, sharedIsHovered } from '../../../../shared/routeCardRows';
import { routeCardNotices, type CardFooterNotice } from '../../../../shared/routeCardNotices';
import { routeNoticeLearnMore } from './routeNoticeLearnMore';
import { dirIdNum } from '../../../../shared/routeCardTrunk';
import { patternChartsFor, type PublishedRunningTimePatterns } from '../../../utils/servicePatterns';
import type { VariantFamily } from '../../../../shared/routeVariants';
import { explainerFor, FIRST_LAST_TRIP_ALLOWANCE_HINT, OVERNIGHT_PART_OF_ROUTE, scheduleEndedNoFiguresNotice } from '../../../../shared/noticeCopy';
import { scheduleEndedLong } from '../../../../shared/feedAvailability';
import type { RouteLabel } from '../../../../shared/routeFacts';
import { directionBranchFallback } from '../../../../shared/headsignDisplay';
import type { LiveRowGap } from '../../../../shared/liveWording';
import { liveOrScheduleProps, type RowSchedule } from '../../../utils/liveRowValue';
import { soleDestinationRow } from '../../../../shared/liveGrouping';
import { cardAgencyFacts, cardAgencySlug } from './cardAgency';
import { heldSizeOf, OneHeightRows, type HeldSizes } from './OneHeightRows';
import { useRouteCardModel } from './useRouteCardModel';
import { routeCardReport } from './routeCardReport';

/**
 * Labels for the full-day schedule's direction pills. Uses the bound label
 * (Westbound), else the destination from the headsign ("To Downtown"), and
 * only falls back to the shared unnamed-direction name ("Direction 1", "Direction 2", directionBranchFallback; TEXT.md,
 * CIV-1569) when a direction has neither.
 */
export function directionPillLabels(
  groups: Pick<DirectionGroup, 'dirId' | 'boundLabel' | 'realTier' | 'span'>[],
  shortName: string,
  longName: string,
): string[] {
  const labels = groups.map(group => {
    const bound = group.boundLabel?.trim();
    if (bound) return bound;
    const destinations = [...new Set([...group.realTier, ...group.span]
      .map(direction => formatBranchLabel(direction.headsign, shortName, longName))
      .filter(Boolean))];
    if (destinations.length === 0) return null;
    // Branch labels read "to X" mid-row; a standalone pill starts with a capital.
    const first = destinations[0].charAt(0).toUpperCase() + destinations[0].slice(1);
    if (destinations.length === 1) return first;
    return `${first} / ${destinations[1].replace(/^to\s+/i, '')}`;
  });
  const resolved = labels.map((label, index) => label ?? directionBranchFallback(groups[index].dirId));
  return resolved.map((label, index) =>
    resolved.indexOf(label) === index ? label : `${label} (${resolved.slice(0, index + 1).filter(l => l === label).length})`);
}

export interface DirectionGroup {
  dirId: number;
  realTier: ShapeProperties[];
  span: ShapeProperties[];
  boundLabel?: string;
  directionFeatures?: ShapeProperties[];
}

export interface CurrentRouteData {
  /** The route's identity (the route ID when the feed has no short name): variant families, direction labels. */
  routeShortName: string | null;
  /** What the title shows (route facts' label, CIV-984). The map's route card always sets it; without it the title is built from routeShortName. */
  label?: RouteLabel;
  routeLongName: string | null;
  /** The feed's route_type and agency slug, so the title names the route the same way lists and agency pages do. */
  routeType?: number | string | null;
  agencySlug?: string;
  directions: ShapeProperties[];
}

export interface RouteCardHeadwayProps {
  currentRoute: CurrentRouteData;
  /** The route's agency features (stops, pooled shared-stretch block, both directions), CIV-82. */
  agencyFeatures?: readonly GeoJSON.Feature[];
  /** Compare (CIV-844): colour each destination by name, so it matches on both cards. */
  stableBranchColors?: boolean;
  /** Lettered variants sharing this route's base number (GRTC 1/1A/1B/1C style). */
  variantFamily?: VariantFamily | null;
  routeSlug: string | undefined;
  routeAgency: Agency | undefined;
  setSelectedAgencySlug: ((slug: string | null) => void) | undefined;
  setSelectedRoute: (r: string | null) => void;
  /** A back link in place of "← <agency>": "← Near You" for a route opened from Near You (CIV-930). */
  back?: { to: string; onClick: () => void };
  maxHeadway: number;
  period: TimePeriod;
  setPeriod: (p: TimePeriod) => void;
  directionGroups: DirectionGroup[];
  hideSpan: boolean;
  routeIsStale: boolean;
  selectedRouteOutOfFilter: boolean;
  /** Night and Frequent Service ignore the period and speed filters, so the card shows no notice about them. */
  hideFilterNotices?: boolean;
  /**
   * The Night mode's card (CIV-934): no chart and no period, and each destination row reads its night grade (the 2am to
   * 5am check the Night mode runs), never a daytime value.
   */
  nightView?: boolean;
  expDateStr: string;
  hoveredBranch: HoveredBranch | null;
  setHoveredBranch: (b: HoveredBranch | null) => void;
  onInfoOpen?: OpenInfoFn;
  /** A research mode's own section at the end of the card (Bustang departures, CIV-101); the regular map passes none.
   *  Live passes a function of the destinations its rows already carry (rowLive), to list only the rest (#1877). */
  extra?: React.ReactNode | ((claimed: ReadonlySet<string>) => React.ReactNode);
  /** Live (#1877): a destination row's live vehicles, a count under its name that opens them. The first row naming a
   *  destination (its key) carries it. */
  rowLive?: (feature: ShapeProperties) => { key: string; subLabel: string; /** Live gaps: the row's bold live line over its timetable (CIV-3158). */ gap?: LiveRowGap; onClick?: () => void; /** The row's vehicles, listed right under it when opened (Ryan, 2026-11-27: never a separate list). */ below?: React.ReactNode } | null;
  /** Live (CIV-5473): drawn in place of the schedule's chart, so a Live card never shows scheduled service as if it ran. Null draws no chart. */
  chart?: React.ReactNode;
  /** Live (CIV-5473): the heading over the direction rows, with its right end ("Buses on the route", "Live now"). */
  rowsHeading?: { label: string; end: string };
  /** Live (CIV-5253): a line under the card's name ("Locations last updated at …" while the route's vehicles aren't reporting). */
  titleNote?: React.ReactNode;
  /** Live (#1877): rows after a direction's own rows, for live vehicles whose trips end at a stop no row goes to. */
  directionExtra?: (dirId: number) => React.ReactNode;
  /** Live: a direction's shared stretch's live gaps (CIV-3158 follow-up); with rowLive set, the shared row reads live/schedule. */
  sharedLive?: (dirId: number) => LiveRowGap | null | undefined;
}

export const RouteCardHeadway: React.FC<RouteCardHeadwayProps> = ({
  currentRoute,
  agencyFeatures,
  stableBranchColors: stableColors = false,
  variantFamily,
  routeSlug,
  routeAgency,
  setSelectedAgencySlug,
  setSelectedRoute,
  back,
  maxHeadway,
  period,
  setPeriod,
  directionGroups,
  hideSpan,
  routeIsStale,
  selectedRouteOutOfFilter,
  hideFilterNotices = false,
  nightView = false,
  expDateStr,
  hoveredBranch,
  setHoveredBranch,
  onInfoOpen,
  extra,
  rowLive,
  sharedLive,
  chart,
  rowsHeading,
  titleNote,
  directionExtra,
}) => {
  const [hoveredHour, setHoveredHour] = React.useState<number | null>(null);
  const spareRef = React.useRef<HTMLDivElement>(null);
  const reportRef = React.useRef<CardReportButtonHandle>(null);
  const agencySlug = cardAgencySlug(currentRoute, routeSlug);
  // CIV-4443 (Ryan picked 1): a schedule over 90 days ended shows no figures, only that it ended.
  const figuresHidden = !!routeAgency && scheduleEndedLong(routeAgency);
  const { agencyDisplayName, listingEndedDate, listingEnded, routeOverrideNote, noticeAgency } = cardAgencyFacts({ currentRoute, routeSlug: agencySlug, routeAgency, routeIsStale });
  // The card's rows, built once (CIV-987): every part below reads this model.
  const model = useRouteCardModel({ currentRoute, routeAgency, directionGroups, agencyFeatures, period, maxHeadway, nightView, stableColors, hideSpan });
  const { displayGroups, primaryMultiBranch } = model;
  // The destinations whose live vehicles a row carries (rowLive, #1877), known before the rows draw so `extra` lists only the rest.
  const claimedLive = new Set<string>(rowLive ? model.groups.flatMap(g => [...g.rows.map(r => r.feature), ...g.spanRows.map(s => s.feature)]).flatMap(f => { const k = f ? rowLive(f)?.key : null; return k ? [k] : []; }) : []);
  const selectedPeriod = period !== 'all' ? TIME_PERIODS.find(p => p.key === period) : undefined;
  // Every notice on the card, decided in one place (CIV-1200), each in its place (CIV-1202; docs/style/TEXT.md "Card notices").
  const notices = routeCardNotices({
    directions: currentRoute.directions,
    model,
    nightView,
    agencyFeatures,
    period,
    maxHeadway,
    selectedRouteOutOfFilter,
    hideFilterNotices,
    unevenEnabled: FEATURES.unevenBanner,
    variantShortNames: FEATURES.routeVariants && variantFamily ? variantFamily.members.map(m => originVariantText(m.shortName)) : null,
    agency: noticeAgency,
    routeOverrideNote,
    routeIsStale,
    expDateStr,
    listingEndedDate,
    listingEnded,
  });
  const renderFooterNotice = (notice: CardFooterNotice) => {
    // Drawn only where the card has an info panel to open.
    const info = onInfoOpen;
    if (!info) return null;
    const code = notice.code;
    switch (code) {
      case 'N4':
        return <NewScheduleDataNotice key={notice.code} on="route" agency={routeAgency!} onInfoOpen={info} />;
      case 'N5':
        return <CorrectedDataNotice key={notice.code} on="route" agency={routeAgency!} overrideNote={routeOverrideNote!} onInfoOpen={info} />;
      default:
        // CIV-5431: every other footer notice is one CardHelpNotice; its Learn more passes what its code reads.
        return (
          <CardHelpNotice
            key={notice.code}
            message={notice.text!}
            onLearnMore={() => info('about', routeNoticeLearnMore(code, { routeAgency, listingEndedDate, listingEnded, expDateStr }))}
          />
        );
    }
  };

  const reportServiceLines = model.reportServiceLines;
  // One route name for the title, the sparkline and the issue report (shared/routeDisplay.ts).
  const routeLabel = currentRoute.label ?? routeLabels({ shortName: currentRoute.routeShortName, longName: currentRoute.routeLongName, routeType: currentRoute.routeType ?? currentRoute.directions[0]?.routeType, agencySlug, agencyName: agencyDisplayName });
  // Plain text keeps the dash (report details, the chart window's screen-reader name); on screen the title is RouteTitleName (CIV-1128).
  const routeTitle = routeLabel.text;
  const report = routeCardReport({ currentRoute, routeAgency, routeSlug: agencySlug, agencyDisplayName, routeTitle, nightView, selectedPeriod, reportServiceLines });

  const patternLabel = routePatternLabel(currentRoute.directions);

  return (
    <SidebarCardShell>
      <SidebarCardHeaderBlock>
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <RouteCardTitle
              label={routeLabel}
              routeShortName={currentRoute.routeShortName}
              routeLongName={currentRoute.routeLongName}
              routeType={currentRoute.routeType ?? currentRoute.directions[0]?.routeType}
              agencySlug={agencySlug}
              agencyName={agencyDisplayName}
              agencyFullName={routeAgency?.name}
              onAgencyClick={agencySlug && setSelectedAgencySlug ? () => { setSelectedAgencySlug(agencySlug); setSelectedRoute(null); } : undefined}
              agencyBackLink
              back={back}
            />
            {titleNote}
          </div>
          <CardReportButton
            ref={reportRef}
            title={report.title}
            details={report.details}
            excludeReasons={[REPORT_REASON.stop]}
          />
        </div>
      </SidebarCardHeaderBlock>
      {figuresHidden ? (
        <p className={`${CARD_NOTICE} mb-3`} data-testid="route-card-schedule-ended">{scheduleEndedNoFiguresNotice(routeAgency?.name ?? 'This agency', expDateStr || undefined, routeAgency?.mayHaveNewerFile)}</p>
      ) : (<>
      {patternLabel && (
        <p className={`${CARD_NOTE} -mt-1 mb-3 truncate`} data-testid="route-pattern-label">{patternLabel}</p>
      )}
      {notices.variants && (
        <p className={`${CARD_NOTICE} -mt-1 mb-3`}>
          {notices.variants.text}
        </p>
      )}
      {chart !== undefined ? chart : !nightView && (() => {
        const HOURS = SPARKLINE_HOURS;
        // CIV-3515, CIV-3890: each direction's bars come from its reading, which reads the card's own Shared stretch value for each hour's period.
        const readings = cardChartReadings(currentRoute, { agencyFeatures, maxHeadway, nightView, directionGroups, period });
        const branchColorOf = stableColors ? stableBranchColors(agencyFeatures, currentRoute.routeShortName) : undefined;
        const hoveredSingleBranch = hoveredBranch?.headsign != null;
        // One hourly series per direction (the direction pills), the inline chart's series, its gap colours,
        // the default branch stack and the route's y-axis top, from the shared hour model (CIV-1118).
        const { perDirection, defaultMerged, hasTrunkSparkline, defaultStackedByHour, scaleMaxFreq } =
          routeHourModel({ groups: displayGroups, directions: currentRoute.directions, primaryMultiBranch, period, hours: HOURS, colorOf: branchColorOf, readingOf: g => readings.of(g, period) });
        // A selected branch row (CIV-512) keeps the chart and its scale: the bars become that direction's
        // trips each hour, split by branch (part-day branches too), each segment its own trips on the
        // route's fixed axis, with the selected branch in full colour and the others faded.
        // Only a direction with two or more branches has a share to show; a one-branch row (Milton 4,
        // MARTA 20's Five Points, TTC 94) leaves the chart exactly as it is.
        const hoveredGroup = hoveredSingleBranch
          ? displayGroups.find(group => dirIdNum(group.dirId) === dirIdNum(hoveredBranch!.directionId))
          : undefined;
        const selectedGroup = hoveredGroup && stackBranches(hoveredGroup).length >= 2 ? hoveredGroup : undefined;
        const isSelectedBranch = (b: ShapeProperties) => matchesHoveredBranch(hoveredBranch, b.headsign, b.routeVariant);
        const selectionStacked = selectedGroup
          ? Object.fromEntries(HOURS.map(h => [h, branchHourStack(stackBranches(selectedGroup), h, isSelectedBranch, branchColorOf)]))
          : null;
        const selectionByHour = selectionStacked
          ? Object.fromEntries(HOURS.map(h => [h, stackHeadway(stackBranches(selectedGroup!), selectionStacked[h], h)])) as Record<number, number | null>
          : null;
        // A selected branch's direction can have no hourly data in the active period. Falling back to
        // the route chart keeps the chart mounted, so its layout does not shift under the pointer (#550).
        const selected = !!selectionByHour && HOURS.some(h => selectionByHour[h] != null);
        // CIV-3827 (#1063 again, Ryan on TTC 510: "all 3 of these charts look like they have entirely different axis"): hovering a
        // row never changes how tall a bar is. The bars stay the card's own series; a hovered branch shows as its share of each bar
        // (its direction's branches split in their own proportions), so the three rows read on one chart.
        const merged = defaultMerged;
        const stackedByHour = selected
          ? Object.fromEntries(HOURS.map(h => [h, defaultMerged[h] != null ? selectionStacked![h] : []])) as NonNullable<typeof selectionStacked>
          : defaultStackedByHour;
        // Full-day view: one pill per direction, opening on the slower one.
        // Single-direction routes get no pills.
        const pillLabels = directionPillLabels(
          perDirection.map(entry => entry.group),
          currentRoute.routeShortName ?? '',
          currentRoute.routeLongName ?? '',
        );
        // Beta only, and only from data already in the agency file: the full-day view's trip time.
        const runningTimes = FEATURES.runningTimes && agencySlug
          ? (getCachedAgencyGeo(agencySlug) as { runningTimes?: PublishedRunningTimes } | undefined)?.runningTimes
          : undefined;
        // A direction with no rows in the period (GO Kitchener eastbound at PM peak) still has its full day: read its route,
        // direction and day from its own features (CIV-3754).
        const featuresOf = (group: DirectionGroup) => {
          const rows = [...group.realTier, ...group.span];
          return rows.length ? rows : currentRoute.directions.filter(d => (d.directionId ?? 0) === group.dirId);
        };
        const tripTimeFor = (group: DirectionGroup) => {
          const features = featuresOf(group);
          const dir = features[0];
          if (!runningTimes || !dir) return null;
          const routeIds = [...new Set(features.map(d => d.routeId))];
          return tripTimeSeriesFor(runningTimes, routeIds, dir.directionId, dir.day as string);
        };
        // CIV-3754 (Ryan, 2026-12-02, Option 1): a direction with several service patterns splits its full-day charts by pattern.
        const runningTimePatterns = FEATURES.runningTimes && agencySlug
          ? (getCachedAgencyGeo(agencySlug) as { runningTimePatterns?: PublishedRunningTimePatterns } | undefined)?.runningTimePatterns
          : undefined;
        const directionOptions = perDirection.map(({ group, byHour }, index) => {
          const features = featuresOf(group);
          const dir = features[0];
          const routeIds = [...new Set(features.map(d => d.routeId))];
          const patterns = dir ? patternChartsFor(runningTimePatterns, routeIds, dir.directionId, dir.day as string) : null;
          return {
            key: `direction-${group.dirId}-${index}`,
            label: pillLabels[index],
            byHour: patterns?.byHour ?? byHour,
            tripTime: patterns && Object.keys(patterns.tripTime.byHour).length ? patterns.tripTime : tripTimeFor(group),
            ...(patterns ? { stackedByHour: patterns.stackedByHour, stackedLegend: patterns.freqLegend } : {}),
            ...(patterns && Object.keys(patterns.tripStack).length ? { tripStack: patterns.tripStack, tripLegend: patterns.tripLegend } : {}),
          };
        });
        // CIV-4882 (Strategy, 2026-12-09): an hour with trips but no gap figure draws a grey "n trips" bar. The trips are each
        // direction's at the stop the card reads (its rows read at the map's stop); where the directions differ, the fewer.
        // CIV-8259: an on-demand card for a part of the day it doesn't run has no rows, and keeps the day's chart as it did with waits.
        const onDemandCard = currentRoute.directions.some(d => isOnDemandRoute(d) && d.hadHourWaits);
        const tripsInHour = (group: DirectionGroup, h: number) => directionHourTrips(group.dirId, onDemandCard ? featuresOf(group) : stackBranches(group), h, readings.headlineIn);
        const tripsByHour = Object.fromEntries(HOURS.filter(h => merged[h] == null).map(h => {
          const counts = perDirection.map(({ group }) => tripsInHour(group, h)).filter(n => n > 0);
          return [h, counts.length ? Math.min(...counts) : 0];
        })) as Record<number, number>;
        const hasAny = HOURS.some(h => merged[h] != null);
        // CIV-8259: an on-demand route has no wait in any hour, so its chart is its trips alone, with no full-day view to open.
        const onDemandTrips = onDemandCard && HOURS.some(h => tripsByHour[h] > 0);
        if (!hasAny && !onDemandTrips) return null;
        return (
          <>
            <HeadwaySparkline
              byHour={merged}
              tripsByHour={tripsByHour}
              stackedByHour={stackedByHour}
              // The legend always names the default stack (none when there is none), so a selection never adds or swaps it.
              legendStackedByHour={defaultStackedByHour ?? {}}
              legendInvisible={selected}
              scaleMaxFreq={scaleMaxFreq || undefined}
              directionOptions={directionOptions}
              period={period}
              onPeriodChange={p => setPeriod(p as TimePeriod)}
              onHourHover={setHoveredHour}
              allowExpand={FEATURES.sparklineExpand && hasAny}
              reserveStackedLegendSpace={hasTrunkSparkline}
              title={routeTitle}
              titleLabel={routeLabel}
            />
          </>
        );
      })()}
      {rowsHeading && <SidebarCardSection label={rowsHeading.label} end={rowsHeading.end}>{null}</SidebarCardSection>}
      <SidebarCardList>
        <OneHeightRows
          model={model}
          hoveredHour={hoveredHour}
          spacerRef={spareRef}
          rowsAt={(hour, heldSizes, copy) => (
            <RouteCardRows
              model={model}
              directionNotices={notices.directions}
              hoveredBranch={copy ? null : hoveredBranch}
              setHoveredBranch={setHoveredBranch}
              hoveredHour={hour}
              heldSizes={heldSizes}
              reportRef={reportRef}
              rowLive={rowLive}
              sharedLive={sharedLive}
              directionExtra={directionExtra}
            />
          )}
        />
        {notices.filter && (
          <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>
            <CardHelpNotice
              message={notices.filter.text}
              onLearnMore={notices.filter.learnMore && onInfoOpen ? () => onInfoOpen('about', { helpTopic: explainerFor('N12'), filterNotice: notices.filter!.pageText ?? notices.filter!.text }) : undefined}
            />
          </div>
        )}
        {/* N14 (CIV-1916, Ryan's D): the first-or-last-trip allowance is said once, here; its rows stay plain. */}
        {model.groups.some(group => group.rows.some(row => !row.night && row.feature?.edgeGapAllowance)) && (
          <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>
            <CardHelpNotice message={FIRST_LAST_TRIP_ALLOWANCE_HINT} onLearnMore={onInfoOpen ? () => onInfoOpen('about', { helpTopic: explainerFor('N14') }) : undefined} />
          </div>
        )}
        {notices.period?.wholePeriod && !model.groups.some(group => group.hasVisibleRows) && (
          <CardFigureRow labelWeight="regular" label="" limited limitedLabel={notices.period.text} />
        )}
        {notices.period && !notices.period.wholePeriod && (
          <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>
            <CardHelpNotice message={notices.period.text} />
          </div>
        )}
        {onInfoOpen && notices.footer.length > 0 && (
          <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>
            {notices.footer.map(renderFooterNotice)}
          </div>
        )}
      </SidebarCardList>
      {/* After the rows, so claimedLive holds every destination they carry. */}
      {typeof extra === 'function' ? extra(claimedLive) : extra}
      {/* The spare space while an hour is pointed at (OneHeightRows). */}
      <div ref={spareRef} aria-hidden="true" />
      </>)}
    </SidebarCardShell>
  );
};

/**
 * The route card's destination rows, by direction: the one row list the map's card, Live's card and Studio's Live panel
 * draw (Ryan, 2026-11-27: "Using the same code perhaps"). `rowLive` adds a row's live vehicles and gaps.
 */
export function RouteCardRows({ model, directionNotices = [], hoveredBranch = null, setHoveredBranch = () => {}, hoveredHour = null, heldSizes, reportRef, rowLive, sharedLive, directionExtra }: {
  model: ReturnType<typeof buildRouteCardModel>;
  directionNotices?: ReturnType<typeof routeCardNotices>['directions'];
  hoveredBranch?: HoveredBranch | null;
  setHoveredBranch?: (b: HoveredBranch | null) => void;
  hoveredHour?: number | null;
  /** Each row's size before pointing, shared with the card's unseen copies of its rows (OneHeightRows). */
  heldSizes?: HeldSizes;
  reportRef: React.RefObject<CardReportButtonHandle | null>;
  rowLive?: RouteCardHeadwayProps['rowLive'];
  sharedLive?: RouteCardHeadwayProps['sharedLive'];
  directionExtra?: RouteCardHeadwayProps['directionExtra'];
}) {
  const { showDirectionSections } = model;
  const notices = { directions: directionNotices };
  // The first row naming a destination carries its live vehicles.
  const claimedLive = new Set<string>();
          // A row's hover sends its destination (and pattern); the row lights when it is the hovered one (#1064).
    const hoverProps = (dirId: number, feature: ShapeProperties | undefined, hover: HoveredBranch | null) => {
      if (!hover || !feature) return {};
      const isHovered = rowIsHovered(hoveredBranch, { dirId, feature });
      return {
        onHoverStart: () => setHoveredBranch(hover),
        onHoverEnd: () => setHoveredBranch(null),
        branchHovered: isHovered,
        branchDimmed: !!hoveredBranch && !isHovered,
      };
    };
    // #1877: the first row naming a destination carries its live vehicles; `extra` lists the destinations none carry.
    const liveProps = (feature: ShapeProperties | undefined, schedule: RowSchedule): { props: Partial<React.ComponentProps<typeof CardDirectionRow>>; below: React.ReactNode } => {
      if (!rowLive) return { props: {}, below: null };
      const live = feature ? rowLive(feature) : null;
      // CIV-5473: a row without vehicles of its own still says "scheduled", never a bold figure with a dot under "Live now".
      if (!live || claimedLive.has(live.key)) return { props: liveOrScheduleProps(null, schedule), below: null };
      claimedLive.add(live.key);
      // Ryan, 2026-11-27: "Why is the number of vehicles on a third line instead of on the fist line like i asked": the
      // destination with its vehicles at the right on line 1. CIV-3158 (Ryan, 2026-11-28): then the live gaps, bold with
      // the dot, then the timetable ("10–13 min apart now" over "scheduled 10 min apart", CIV-5469), never "every 10 min · gaps 10–13 min".
      const value = liveOrScheduleProps(live.gap, schedule);
      return { props: { labelEnd: live.subLabel, ...value, onClick: live.onClick, chevron: !!live.onClick }, below: live.below ?? null };
    };
    return model.groups.map((group, gi) => {
      const coreHovered = sharedIsHovered(hoveredBranch, group.dirId);
      return (
        <React.Fragment key={group.dirId}>
          {gi > 0 && showDirectionSections && <CardDivider />}
          {showDirectionSections && group.boundLabel && (
            <>
              <CardSectionLabel className="mb-0">{group.boundLabel}</CardSectionLabel>
              {notices.directions.filter(n => n.dirId === group.dirId && n.kind === 'no-service').map(n => (
                // A direction with no service reads as a row saying so, not a note: "No trips from 9 AM–3 PM" (CIV-1251).
                <div key={n.kind} className="mt-1"><CardDirectionRow labelWeight="regular" label="" limited limitedLabel={n.text} /></div>
              ))}
            </>
          )}
          {/* #1840 (Ryan, "2"): the shared row sits in its group's rows, so the gap under it matches the gaps between them. */}
          <div className="space-y-1">
          {/* CIV-3524: on a live card, a direction with one destination row has no Shared stretch row: Live reads both
              over the same vehicles, so it would repeat that row's figure. */}
          {group.shared && !(rowLive && soleDestinationRow([...group.rows, ...group.spanRows])) && (() => {
            // CIV-6967: while a chart hour is hovered, the line reads that hour, as the rows do.
            const hovered = sharedShownFigure(group.shared, hoveredHour);
            const figure = hovered ?? sharedShownFigure(group.shared);
            const line = (
              <CardFigureRow
                label={group.shared.label}
                {...figure}
                estimatedTimes={figure.estimated}
                {...(rowLive ? liveOrScheduleProps(sharedLive?.(group.dirId), figure, { firstLine: true }) : {})}
                dimmed={group.shared.dimmed}
                branchHovered={coreHovered}
                branchDimmed={!!hoveredBranch && !coreHovered}
                onHoverStart={() => setHoveredBranch(group.shared!.hover)}
                onHoverEnd={() => setHoveredBranch(null)}
                holdLayout={hoveredHour != null}
                heldSize={heldSizeOf(heldSizes, `${gi}:shared`)}
              />
            );
            // CIV-7212: an hour the line can't be read for shows no line; its space stays, so the rows under it don't move.
            return hovered ? line : <div className="invisible" aria-hidden="true">{line}</div>;
          })()}
            {group.rows.map((row, i) => {
              const d = row.feature;
              if (row.night) {
                const { grade } = row.night;
                return (
                  <FlaggableValue key={`r${i}`} reason={REPORT_REASON.frequency} labelReason={REPORT_REASON.name} reportRef={reportRef} className="block w-full text-left">
                    <CardFigureRow
                      labelWeight="regular"
                      label={row.label}
                      headway={grade ?? undefined}
                      limited={grade == null}
                      limitedLabel={grade == null ? model.noRegularLabel : undefined}
                      subLabel={grade != null && row.night.partOfRoute ? OVERNIGHT_PART_OF_ROUTE : undefined}
                      {...hoverProps(group.dirId, d, row.hover)}
                    />
                  </FlaggableValue>
                );
              }
              const shown = row.display(hoveredHour);
              if (!rowIsDrawn(row, group, model.unnamedRows, shown)) return null;
              const live = liveProps(d, { headway: shown.value.headway, trunkHeadway: shown.value.trunkHeadway, headwayLabel: shown.value.headwayLabel, limited: shown.value.isLimited, limitedLabel: shown.limitedLabel });
              return (
                <React.Fragment key={`r${i}`}>
                <FlaggableValue reason={REPORT_REASON.frequency} labelReason={REPORT_REASON.name} reportRef={reportRef} className="block w-full text-left">
                  <CardFigureRow
                    labelWeight="regular"
                    valueEnd={shown.valueEnd}
                    label={row.label}
                    headway={shown.value.headway}
                    limitedLabel={shown.limitedLabel}
                    colorHeadway={shown.value.colorHeadway}
                    headwayLabel={shown.value.headwayLabel}
                    estimatedTimes={shown.value.estimated}
                    trunkHeadway={shown.value.trunkHeadway}
                    dimmed={shown.value.dimmed}
                    limited={shown.value.isLimited}
                    {...hoverProps(group.dirId, d, row.hover)}
                    {...live.props}
                    holdLayout={hoveredHour != null}
                    heldSize={heldSizeOf(heldSizes, `${gi}:${i}`)}
                  />
                </FlaggableValue>
                {live.below}
                </React.Fragment>
              );
            })}
            {/* Span-only branches use the same limited row whether or not the irregular-service
                filter is on: the filter hides them from the map, not from the route's own card. */}
            {group.spanRows.map((span, si) => { const limitedLabel = span.trips?.words ?? model.limitedWord, live = liveProps(span.feature, { limited: true, limitedLabel }); return (
              <React.Fragment key={span.feature ? `s${si}` : 'smulti'}>
              <CardFigureRow
                labelWeight="regular"
                label={span.label}
                limited
                limitedLabel={limitedLabel}
                {...hoverProps(group.dirId, span.feature, span.hover)}
                {...live.props}
              />
              {live.below}
              </React.Fragment>
            ); })}
            {directionExtra?.(group.dirId)}
          </div>
        </React.Fragment>
      );
    });
}
