import React, { useState, useCallback, useId } from 'react';
import { sidebarCardFrame, CARD_NOTICE } from '../../styles';
import { routeLabels } from '../../../shared/format';
import { RouteTitleName } from '../../components/RouteRowName';
import { CARD_CALLOUT_HEADLINE, CARD_CALLOUT_HEADLINE_TONE, CARD_CALLOUT_TEXT, CardCallout, CardDirectionRow, CardReportButton, SIDEBAR_CARD_BODY, SidebarCardHeaderBlock, SidebarCardListRows, SidebarCardShell, REPORT_REASON } from '../../components/Interval/cardUi';
import RouteCardTitle from '../../components/RouteCardTitle';
import { useFadePresence } from '../../hooks/useFadePresence';
import { PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { bottomSheetFrameClass, BottomSheetHandle, bottomSheetBodyClass, useBottomSheet } from '../../components/ui/BottomSheet';
import { historyDayPeriodValue } from '../../../shared/historyYearMap';
import type { DayType } from '../../../shared/dayTypes';
import type { TimePeriod } from '../../hooks/useIntervalStats';
import ExpandDialog, { ExpandButton } from '../../components/ui/ExpandDialog';
import { reportDetails, REPORT_DETAIL_LABELS } from '../../utils/reportIssue';
import { CLOSE_PLACES, closeLabel, HISTORY_CHART_LABEL, HISTORY_EXPAND_CHART, HISTORY_NO_TRIPS_LABEL, noTripsInPeriodText, HISTORY_TRIP_TIME_NOTE, HISTORY_OLDER_READING_NOTE } from '../../../shared/noticeCopy';
import { TRIP_TIME_LABEL } from '../../../shared/liveWording';
import { RouteHistoryChart } from './RouteHistoryChart';
import type { RouteHistoryEntry, RouteSnapshot } from './types';
import { periodMinutes, shownMinutes, MIN_CHART_VALUES, historyRouteMode, snapshotHeadwayLabel, changeHeadline, changeSummary, frequencyChangeNote, ChangeTone, tripTimeChange, routeHistorySnapshots } from './historySnapshots';

/** The neutral callout's outline, for the tinted frequency box, so both History boxes have the same edge (CIV-1127). */
const CALLOUT_OUTLINE = 'border border-[var(--border-primary)]';

/** One change box on the History route card: both boxes (frequency, trip time) are this piece, so their tint,
 *  headline colour and outline cannot differ (CIV-1127). Grey when a change is neither better nor worse. */
function ChangeBox({ tone, headline, dates, note, testId }: { tone: ChangeTone; headline: string; dates: string; note: string; testId: string }) {
  return (
    <CardCallout tone={tone} className={tone === 'neutral' ? 'mt-3' : `mt-3 ${CALLOUT_OUTLINE}`} data-testid={`${testId}-box`} data-tone={tone}>
      <p className={tone === 'neutral' ? CARD_CALLOUT_HEADLINE : CARD_CALLOUT_HEADLINE_TONE[tone]} data-testid={testId}>{headline}</p>
      <p className={CARD_CALLOUT_TEXT}>{dates}</p>
      <p className={`${CARD_NOTICE} mt-1`}>{note}</p>
    </CardCallout>
  );
}

export function RouteHistoryCard({
  route,
  agencyName,
  agencySlug,
  onBack,
  frameClassName,
  frameStyle,
  sheetVisible,
  period,
  day = 'Weekday',
}: {
  /** The Time chip's period: the rows, chart and summary read that period's values (CIV-389). */
  period: TimePeriod;
  /** History's day (CIV-1425): Weekday unless the beta day picker says Saturday or Sunday. */
  day?: DayType;
  route: RouteHistoryEntry;
  agencyName: string;
  agencySlug: string;
  onBack: () => void;
  /** Placement and fade shared by History's panels (the regular cards' sidebar rule). */
  frameClassName: string;
  frameStyle: React.CSSProperties;
  /** Whether History's panels are showing; the phone sheet uses it in place of frameClassName's fade. */
  sheetVisible: boolean;
}) {
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  // The sheet opens like the map's route sheet: it fades and slides up when a route is picked
  // (this card mounts) and when History opens, and slides back down when History closes.
  const { visible: sheetEntered } = useFadePresence(true);
  const sheetMode = isPhone;
  const { expanded: sheetExpanded, handle: sheetHandle } = useBottomSheet(route.routeShortName);
  // The chart fill's gradient id. Not the route name: a name with a space ("Local Weekday") made
  // url(#…) invalid, so the fill fell back to solid black. Only letters, digits, - and _ are kept.
  const gradientId = `sparkline-grad-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const { newestFirst: snaps } = routeHistorySnapshots(route);
  const routeMode = historyRouteMode(route, agencySlug);
  // The chart and summary use the snapshots with a value in the period; rows list every snapshot.
  const valued = snaps.filter(s => periodMinutes(s, period, day) != null);
  const chartSnaps = [...valued].reverse();
  const showChart = chartSnaps.length >= MIN_CHART_VALUES;
  const snapHeadway = (snap: RouteSnapshot): number => periodMinutes(snap, period, day) ?? NaN;

  const first = valued[valued.length - 1] ?? snaps[snaps.length - 1];
  const last = valued[0] ?? snaps[0];
  // The line's colour follows the same minutes as the rows and the summary (#1085).
  const firstHw = shownMinutes(snapHeadway(first));
  const lastHw = shownMinutes(snapHeadway(last));
  const worse = lastHw > firstHw;
  const better = lastHw < firstHw;
  const summary = changeSummary(route, period, day);
  const tripTime = tripTimeChange(route, day);
  // The snapshot under the pointer or keyboard, on a row or a chart point: its row highlights like a route card row and
  // its point grows and shows its value (Ryan: "when u hover over a date in this list does it hihglight it on the date on the chart too").
  const [hoveredSnap, setHoveredSnap] = useState<RouteSnapshot | null>(null);
  // The wide view (CIV-1026): every snapshot, in the route card chart's expand window.
  const [chartExpanded, setChartExpanded] = useState(false);
  const closeChart = useCallback(() => setChartExpanded(false), []);
  const hws = chartSnaps.map(snapHeadway);
  // The status tokens follow the colour-vision setting on their own (index.css).
  const lineColor = worse ? 'var(--status-negative)' : better ? 'var(--status-positive)' : 'var(--status-neutral)';

  return (
    // The regular route card's frame, title and rows (RouteCardTitle, direction rows): the agency name
    // above the title goes back to the agency, as on the map's route card.
    // On phones it opens in the map route card's bottom sheet (#1028 item 23).
    <div className={sheetMode ? bottomSheetFrameClass(sheetVisible && sheetEntered) : sidebarCardFrame(sheetVisible && sheetEntered)} style={sheetMode ? undefined : frameStyle}>
    {/* The report form takes the card's width, as on the map's route card. */}
    <div data-report-anchor="true" className={sheetMode ? bottomSheetBodyClass(sheetExpanded) : SIDEBAR_CARD_BODY}>
    {sheetMode && <BottomSheetHandle expanded={sheetExpanded} handle={sheetHandle} />}
    <SidebarCardShell>
      <SidebarCardHeaderBlock>
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <RouteCardTitle
              routeShortName={route.routeShortName}
              routeLongName={route.routeName || null}
              routeType={route.currentRouteType ?? null}
              agencySlug={agencySlug}
              agencyName={agencyName}
              onAgencyClick={onBack}
              agencyBackLink
            />
          </div>
          <CardReportButton
            title={`History: ${agencyName} ${route.routeShortName}`}
            details={reportDetails([
              [REPORT_DETAIL_LABELS.agency, agencyName],
              ['Route', `${route.routeShortName}${route.routeName ? ` ${route.routeName}` : ''}`],
              ['Snapshots', snaps.map(s => s.label).join(', ')],
              ...(day !== 'Weekday' ? [['Day', day] as [string, string]] : []),
            ])}
            excludeReasons={[REPORT_REASON.stop]}
          />
        </div>
      </SidebarCardHeaderBlock>

      {/* The chart sits on the card with no box, as the route card's hour chart does (#1028 item 10); its icon opens the wide view. */}
      {showChart && (
        <div className="mt-3 relative pt-5">
          <ExpandButton label={HISTORY_EXPAND_CHART} onClick={() => setChartExpanded(true)} />
          <RouteHistoryChart snaps={chartSnaps} minutes={hws} lineColor={lineColor} gradientId={gradientId} hoveredSnap={hoveredSnap} onHover={setHoveredSnap} />
        </div>
      )}
      {chartExpanded && showChart && (
        <ExpandDialog title={<RouteTitleName label={routeLabels({ shortName: route.routeShortName, longName: route.routeName || null, routeType: route.currentRouteType ?? undefined, agencySlug, agencyName })} />} ariaLabel={HISTORY_CHART_LABEL} closeLabel={closeLabel(CLOSE_PLACES.chart)} onClose={closeChart}>
          <div className="mt-4">
            <RouteHistoryChart wide snaps={chartSnaps} minutes={hws} lineColor={lineColor} gradientId={`${gradientId}-wide`} hoveredSnap={hoveredSnap} onHover={setHoveredSnap} />
          </div>
        </ExpandDialog>
      )}

      <SidebarCardListRows className="mt-3">
        {snaps.map((snap, i) => {
          const hw = periodMinutes(snap, period, day);
          const older = i < snaps.length - 1 ? periodMinutes(snaps[i + 1], period, day) : null;
          // A weekend day with no trips at all says so in the row's limited slot (CIV-1425). A weekday period the build
          // recorded no trip in says "No midday buses" there (CIV-471); a mode with no approved word leaves it blank.
          const noTripsLabel = historyDayPeriodValue(snap, day, period).kind !== 'none' ? null
            : day === 'Weekday' ? noTripsInPeriodText(period, routeMode) : HISTORY_NO_TRIPS_LABEL;
          const delta = hw != null && older != null ? hw - older : null;
          const charted = hw != null && showChart;
          return (
            // Focus and a tap highlight the row and its point too (a tap elsewhere moves focus and clears it); the row's own hover does it for the pointer.
            <div
              key={`${snap.label}-${i}`}
              tabIndex={charted ? 0 : undefined}
              className="focus:outline-none"
              onFocus={charted ? () => setHoveredSnap(snap) : undefined}
              onBlur={charted ? () => setHoveredSnap(null) : undefined}
              onClick={charted ? () => setHoveredSnap(snap) : undefined}
            >
            <CardDirectionRow
              label={snap.label}
              headway={hw ?? undefined}
              // The snapshot's own minutes, as in the chart, the summary and the change beside it (#1085):
              // rounding to the half hour once made NFTA 76 read 360 beside a chart reading 349.
              headwayLabel={hw != null ? snapshotHeadwayLabel(snap, period, hw, day) : undefined}
              headwaySuffix={delta ? (delta > 0 ? `+${delta}` : `${delta}`) : undefined}
              headwaySuffixTone={delta ? (delta > 0 ? 'negative' : 'positive') : undefined}
              limited={noTripsLabel != null}
              limitedLabel={noTripsLabel ?? undefined}
              // Regular weight, like the map cards' destination rows (CIV-971).
              labelWeight="regular"
              // A value that does not fit beside the date ("every 15–30 min -6" in a narrow panel) goes under it at the
              // right, as the route cards' long values do (CIV-1143, Ryan 2026-10-30).
              valueEnd
              onHoverStart={charted ? () => setHoveredSnap(snap) : undefined}
              onHoverEnd={charted ? () => setHoveredSnap(null) : undefined}
              branchHovered={charted && snap === hoveredSnap}
            />
            {/* CIV-4851: a figure read the older way says so (wording from Editorial; nothing shows off the dev server until then). */}
            {snap.olderReading && HISTORY_OLDER_READING_NOTE && <div className="text-xs text-[var(--text-dim)]" data-testid="history-older-reading">{HISTORY_OLDER_READING_NOTE}</div>}
            </div>
          );
        })}
      </SidebarCardListRows>

        {/* Two short boxes from one piece (CIV-1127): the frequency change, then the trip time, each in its better
            or worse colour with its dates on their own line and one sentence. */}
        {summary && (
          <ChangeBox tone={summary.worse ? 'negative' : 'positive'} headline={summary.text} dates={summary.subtext} note={frequencyChangeNote(day)} testId="history-frequency" />
        )}
        {tripTime && (
          <ChangeBox tone={tripTime.tone} headline={changeHeadline(TRIP_TIME_LABEL, tripTime.first, tripTime.last)} dates={tripTime.dates} note={HISTORY_TRIP_TIME_NOTE} testId="history-trip-time" />
        )}
    </SidebarCardShell>
    </div>
    </div>
  );
}
