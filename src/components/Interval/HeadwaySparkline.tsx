import React, { useCallback, useEffect, useState } from 'react';
import { RouteTitleName } from '../RouteRowName';
import { headwayToTierColor } from '../../../shared/colors';
import { useColorMode } from '../../hooks/useColorMode';
export { headwayToTierColor };
import { CARD_NOTE, CHART_HEADING, CURSOR_POINTER, EXPAND_DIALOG_WIDE_WIDTH, HEADING_GAP, TRANSITION_INSTANT } from '../../styles';
import { SPARKLINE_HOURS, SPARKLINE_HOUR_LABELS } from '../../../shared/config';
import { clockTime } from '../../../shared/timeText';
import type { PeriodKey } from '../../hooks/useIntervalStats';
import type { HeadwayByHour } from '../../hooks/useAgencyData';
import Pill from '../ui/Pill';
import ExpandDialog, { ExpandButton } from '../ui/ExpandDialog';
import DataTable from '../ui/DataTable';
import LegendItem from '../ui/LegendItem';
import { headwayEvery, runTimeAmount } from '../../utils/headwayText';
import { SPARK_BAR_OPACITY, SparkBar, SparkColumns, type SparkColumn } from '../charts/SparkBar';
import { TripTimeStrip, AxisOverlay, tripTimeAxisTicks, tripTimeHeading, FULL_DAY_BAR_SHAPE, CARD_BAR_SHAPE, type TripTimeStack } from './TripTimeStrip';
import { type TripTimeSeries } from '../../utils/tripTime';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { encodeFullDayUrlState, parseFullDayUrlState } from '../../../shared/shareUrlState';
import { HOUR_TO_PERIOD, PERIOD_BANDS } from '../../../shared/sparklinePeriods';
import { FullDayPeriodBands, HoveredPeriodName } from './FullDayPeriodBands';
import { combinedPerMinute } from '../../../shared/combinedService';
import { slowerDirectionKey } from '../../utils/slowerDirection';
export { slowerDirectionKey };
import { tripsPerHourAxisTicks, type AxisTick, hourBarEmphasis, hourChartLitPeriod, hourChartMaxFreq, sparklineBarHeight, sparklineFloorHeight } from '../../../shared/hourChartModel';
import { countOf } from '../../../shared/overflowText';
import { CLOSE_PLACES, closeLabel, FREQUENCY_LABEL, TRIPS_PER_HOUR_LABEL, EXPAND_SCHEDULE_LABEL, SCHEDULE_DIRECTION_LABEL, SCHEDULE_OVERVIEW_TITLE, ALL_PERIODS_SHOWN_NOTE, TIME_LABEL } from '../../../shared/noticeCopy';
export { tripsPerHourAxisTicks, sparklineBarHeight };

/** Bar area height of the route card's compact sparkline, in px. The one place to change it. */
export const SPARKLINE_CARD_HEIGHT = 38;
/** Bar area height of each full-day chart (frequency and trip time, the same so they compare), in px. */
export const SPARKLINE_EXPANDED_HEIGHT = 150;
/** The same on phones, where the two charts stack in a short screen. */
export const SPARKLINE_EXPANDED_HEIGHT_PHONE = 100;
/**
 * Each full-day chart when both directions show at once, in px. Desktop: a 2x2 grid (frequency charts
 * stacked on the left, trip time charts on the right), each half the dialog wide. Phone: all four stacked.
 */
/** The full-day chart's axis text: the clock labels under the bars, and (CIV-1343) the y axis unit, so it reads as an axis label, not a second title. */
const AXIS_LABEL = 'text-xs text-[var(--text-dim)]';
/** The full-day frequency chart's unit line (CIV-1311), and its invisible twin over the trip time chart. */
const UNIT_LINE = `${AXIS_LABEL} leading-tight`;
export const SPARKLINE_PAIRED_HEIGHT = 96;
export const SPARKLINE_PAIRED_HEIGHT_PHONE = 44;

const HOURS = SPARKLINE_HOURS;

const BAR_OPACITY = SPARK_BAR_OPACITY;

// Label positions: 6 AM, 12 PM, 6 PM, 12 AM
const HOUR_LABELS = SPARKLINE_HOUR_LABELS;

/** The app's one time format (CIV-1095): "7 AM". */
const formatClock = clockTime;

/** One row of clock labels under a chart column, every third hour so the 12px labels don't collide. The last column, the
 *  5 AM hour placed after the night (#100), is always labelled, so its bar reads as the next morning, not a late run; a
 *  label within two columns of it (3 AM) gives way (CIV-3754). */
/** Room right of a full-day chart for half its last clock label, which sits centred under the last column (CIV-3754). */
const LAST_LABEL_ROOM = 'pr-4';

function ClockLabels({ className = '' }: { className?: string }) {
  const last = HOURS.length - 1;
  return (
    <div className={`flex gap-px mt-1 ${className}`} data-testid="full-day-clock-labels">
      {HOURS.map((h, i) => (
        <div key={h} className="flex-1 min-w-0 text-center">
          <span className={`${AXIS_LABEL} whitespace-nowrap ${i === last ? '' : i > last - 3 ? 'hidden' : i % 6 === 0 ? '' : i % 3 === 0 ? 'hidden sm:inline' : 'hidden'}`}>
            {formatClock(h * 60)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The full-day view's frequency chart title, beside "Trip time" (Ryan, CIV-1094); the word lives in noticeCopy (CIV-1160). */
export { FREQUENCY_LABEL };

function formatHourTitle(h: number, headway: number): string {
  return `${formatClock(h * 60)}: ${headwayEvery(headway)}`;
}

function tripTimeAbout(minutes: number): string {
  return `about ${runTimeAmount(minutes)}`;
}

function formatTripTimeTitle(h: number, minutes: number): string {
  return `${formatClock(h * 60)}: ${tripTimeAbout(minutes)}`;
}

type HourStack = Record<number, { label: string; headway: number; color: string; faded?: boolean }[]>;
type LegendEntry = { label: string; color: string };
/**
 * One direction of the full-day view. CIV-3754 (Ryan, 2026-12-02, Option 1): where the route has several service patterns,
 * its frequency bars stack by pattern and its trip time bars by the stretches of line each pattern adds, each with its legend.
 */
type DirectionOption = { key: string; label: string; byHour: HeadwayByHour; tripTime?: TripTimeSeries | null; stackedByHour?: HourStack; stackedLegend?: LegendEntry[]; tripStack?: TripTimeStack; tripLegend?: LegendEntry[] };

/**
 * A chart's colour key, under its clock times (CIV-3803, Ryan, 2026-12-02, "1": "times right under the bars, branch names
 * below"). Branches side by side while they fit, wrapping to the next line when they don't (CIV-936).
 */
export function ChartLegend({ items, invisible = false, testId = 'sparkline-branch-legend' }: { items: LegendEntry[]; invisible?: boolean; testId?: string }) {
  return (
    <div data-testid={testId} className={`flex min-h-[10px] flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 ${CARD_NOTE} leading-tight ${invisible ? 'invisible' : ''}`}>
      {items.map((segment, i) => (
        <LegendItem key={`${segment.label}-${i}`} color={segment.color}>{segment.label}</LegendItem>
      ))}
    </div>
  );
}

interface HourlySparklineProps {
  byHour: HeadwayByHour;
  /** Branch segments per hour; a `faded` segment is drawn at the out-of-period fade (a selected branch's others). */
  stackedByHour?: Record<number, { label: string; headway: number; color: string; faded?: boolean }[]>;
  /** The legend's branches, when they differ from the stack's (default: the stack's own). */
  legendStackedByHour?: Record<number, { label: string; headway: number; color: string; faded?: boolean }[]>;
  /** Keep the legend's space but hide it, so a selection doesn't shift the card under the pointer. */
  legendInvisible?: boolean;
  /**
   * The route's one y-axis top, as trips per minute (1 / shortest headway across every direction and
   * branch), so selecting a branch or a full-day direction never rescales the bars (CIV-512).
   */
  scaleMaxFreq?: number;
  directionOptions?: DirectionOption[];
  period?: string;
  onPeriodChange?: (period: string) => void;
  onPeriodHover?: (period: string | null) => void;
  onHourHover?: (hour: number | null) => void;
  /** Beta-only control for opening the full-day schedule view. */
  allowExpand?: boolean;
  /** Keep the legend's vertical space while a route branch is hovered. */
  reserveStackedLegendSpace?: boolean;
  title?: string;
  /** The route, when the full-day window's title names it: drawn as the route title (CIV-1128); `title` stays its plain text. */
  titleLabel?: { primary: string; secondary?: string; text: string };
  /** Used by the modal's larger, all-period rendering. */
  expanded?: boolean;
  /** Full-day view only: trip time by hour, drawn as a strip on the chart's own hour columns. */
  tripTime?: TripTimeSeries | null;
  /**
   * Both directions at once: this chart is one of the full-day view's two direction blocks. It takes the
   * smaller paired height, follows one hovered hour (and so one hovered period) shared with the other
   * blocks, and leaves the readout to the parent.
   */
  sharedHour?: number | null;
  onSharedHour?: (hour: number | null) => void;
  /** Y-axis ticks (full-day, both directions): drawn over the bars, labels in a gutter the parent leaves. */
  yAxis?: AxisTick[];
  /** The card chart's hover text for an hour, for a series that isn't a frequency (CIV-2182: Fleet's vehicles by time of day). */
  hourTitle?: (hour: number) => string | undefined;
  /** Each hour's bar colour in place of its frequency tier (CountSparkline's own scale: Live's late share, CIV-3159). */
  colorByHour?: Record<number, string>;
  /** Name only a hovered period above the bars: the section's heading names the picked one (Studio's Live panel, CIV-3159). */
  periodOnHoverOnly?: boolean;
  /**
   * CIV-4882 (Strategy, 2026-12-09): each hour's trips at the stop the chart reads. An hour with trips but no gap figure draws the
   * smallest bar in the no-tier grey, titled "1 trip" / "2 trips", never blank and never a tier colour; only a 0-trip hour is blank.
   */
  tripsByHour?: Record<number, number>;
  /** CIV-5473: the chart sits right under its section's heading and has no period to name, so it keeps no room for one. */
  underHeading?: boolean;
}

export function HeadwaySparkline({ underHeading = false, tripsByHour, byHour, stackedByHour, directionOptions, period, onPeriodChange, onPeriodHover, onHourHover, allowExpand = false, reserveStackedLegendSpace = false, title = SCHEDULE_OVERVIEW_TITLE, titleLabel, expanded = false, tripTime, legendStackedByHour, legendInvisible = false, scaleMaxFreq, sharedHour, onSharedHour, yAxis, hourTitle, colorByHour, periodOnHoverOnly = false }: HourlySparklineProps) {
  const colorMode = useColorMode();
  const [hoveredPeriod, setHoveredPeriod] = useState<string | null>(null);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const phone = useMediaQuery(PHONE_MEDIA_QUERY);
  // Hovering the trip-time strip reports that hour's trip time in the hover line instead.
  const [hoveredTripHour, setHoveredTripHour] = useState<number | null>(null);
  // Only the route card's chart (not the copy inside the full-day view) is linkable.
  const ownsUrl = allowExpand && !expanded;
  const [linkedFullDay] = useState(() => (
    ownsUrl && typeof window !== 'undefined' ? parseFullDayUrlState(window.location.search) : null
  ));
  const [isExpanded, setIsExpanded] = useState(() => linkedFullDay?.open ?? false);
  const closeExpanded = useCallback(() => setIsExpanded(false), []);
  // Two directions show side by side as four charts; one hovered hour is shared by all of them.
  const [modalHour, setModalHour] = useState<number | null>(null);
  const bothDirections = directionOptions?.length === 2;
  const [pickedDirection, setPickedDirection] = useState<string | null>(() => linkedFullDay?.direction ?? null);

  const defaultDirection = slowerDirectionKey(directionOptions);
  useEffect(() => {
    if (!ownsUrl) return;
    syncUrlParams(encodeFullDayUrlState({ open: isExpanded, direction: pickedDirection }, defaultDirection));
  }, [ownsUrl, isExpanded, pickedDirection, defaultDirection]);
  // Closing the route card closes the full-day view, so its params go with it.
  useEffect(() => {
    if (!ownsUrl) return;
    return () => syncUrlParams(encodeFullDayUrlState({ open: false, direction: null }, null));
  }, [ownsUrl]);

  const sharedMode = !!onSharedHour;
  const H = expanded
    ? (sharedMode
      ? (phone ? SPARKLINE_PAIRED_HEIGHT_PHONE : SPARKLINE_PAIRED_HEIGHT)
      : (phone ? SPARKLINE_EXPANDED_HEIGHT_PHONE : SPARKLINE_EXPANDED_HEIGHT))
    : SPARKLINE_CARD_HEIGHT;
  const displayedByHour = byHour;
  // The full-day view shows the direction picked with the pills above it;
  // the inline chart always shows the route's merged schedule.
  const expandedDirection = (pickedDirection != null && directionOptions?.some(option => option.key === pickedDirection))
    ? pickedDirection
    : defaultDirection;
  const modalByHour = directionOptions?.find(option => option.key === expandedDirection)?.byHour ?? byHour;
  const valids = HOURS.map(h => displayedByHour[h]).filter((v): v is number => v != null);
  if (valids.length === 0 && !HOURS.some(h => (tripsByHour?.[h] ?? 0) > 0)) return null;

  // Count charts (colorByHour) carry no frequency; the expanded view has its own readout.
  const hourRows = expanded || colorByHour ? [] : HOURS.flatMap(hour => {
    const headway = displayedByHour[hour];
    const trips = tripsByHour?.[hour] ?? 0;
    const figure = headway != null ? headwayEvery(headway) : trips > 0 ? countOf(trips, 'trip') : null;
    return figure ? [{ hour, figure }] : [];
  });

  // The route's fixed top when given (never below the tallest bar shown), else this series' busiest hour.
  const maxFreq = hourChartMaxFreq([displayedByHour], HOURS, scaleMaxFreq);

  const activePeriodKey = expanded ? null : period && period !== 'all' ? period : null;

  const interactive = !!onPeriodChange;
  // One bar look at both sizes (CIV-496): round-ended bars filling the same share of each
  // hour's column. The card's 7px bar fills about half its column; the full-day view keeps that share.
  const barShape = expanded ? FULL_DAY_BAR_SHAPE : CARD_BAR_SHAPE;

  const posFromEvent = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return Math.min(Math.floor(fraction * HOURS.length), HOURS.length - 1);
  };

  const handleMouseMove = interactive ? (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.min(Math.floor(fraction * HOURS.length), HOURS.length - 1);
    const hour = HOURS[idx];
    const p = HOUR_TO_PERIOD[hour] ?? null;
    setHoveredPeriod(p);
    setHoveredHour(hour);
    onPeriodHover?.(p);
    onHourHover?.(hour);
    onSharedHour?.(hour);
  } : undefined;

  const handleClick = interactive ? (e: React.MouseEvent<HTMLDivElement>) => {
    if (expanded) return;
    const clicked = HOUR_TO_PERIOD[HOURS[posFromEvent(e)]];
    // CIV-239: clicking the chosen band again keeps it; there is no All day to go back to.
    if (clicked && clicked !== period) onPeriodChange(clicked);
  } : undefined;

  const handleMouseLeave = interactive ? () => {
    setHoveredPeriod(null);
    setHoveredHour(null);
    onPeriodHover?.(null);
    onHourHover?.(null);
    onSharedHour?.(null);
  } : undefined;

  const readoutHour = hoveredTripHour ?? hoveredHour;
  // With both directions showing, the hovered hour (and its period band) is shared, so it shows in every chart.
  // With nothing hovered, the band stays behind the selected period, so it shows which hours the numbers below
  // come from (CIV-933). Hovering moves it; leaving the chart brings it back.
  const hoverPeriod = sharedMode ? (sharedHour != null ? HOUR_TO_PERIOD[sharedHour] ?? null : null) : hoveredPeriod;
  const litPeriod = hourChartLitPeriod(hoverPeriod, activePeriodKey, displayedByHour, HOURS);
  const bands = litPeriod ? PERIOD_BANDS[litPeriod] : null;
  // The full-day view names the hovered period on each chart's title line (CIV-1094), so only the card's chart names it here.
  const activeLabelKey = (expanded ? null : hoveredPeriod ?? (!periodOnHoverOnly && period && period !== 'all' ? period : null)) as PeriodKey | null;
  const legendSource = legendStackedByHour ?? stackedByHour;
  const stackedLegend = legendSource
    ? Array.from(new Map(
      Object.values(legendSource).flat().map(segment => [segment.label, segment]),
    ).values())
    : [];

  // The full-day grid shows both directions at once, or the one picked (or only) direction. Every chart
  // shares one frequency scale and one trip time scale across the route's directions, so bars and axes compare.
  const pairH = phone ? SPARKLINE_PAIRED_HEIGHT_PHONE : SPARKLINE_PAIRED_HEIGHT;
  const pickedOption = directionOptions?.find(option => option.key === expandedDirection);
  const gridBlocks: DirectionOption[] = bothDirections
    ? directionOptions!
    : [{ ...(pickedOption ?? {}), key: expandedDirection ?? 'all', label: '', byHour: modalByHour, tripTime: pickedOption ? pickedOption.tripTime : tripTime }];
  const scaleSources = directionOptions && directionOptions.length > 0 ? directionOptions : gridBlocks;
  const pairMaxFreq = hourChartMaxFreq(scaleSources.map(option => option.byHour), HOURS, scaleMaxFreq);
  const pairTripMax = Math.max(0, ...scaleSources.flatMap(option => HOURS.map(h => option.tripTime?.byHour[h]).filter((v): v is number => v != null)));
  const pairFreqTicks = tripsPerHourAxisTicks(pairMaxFreq, pairH);
  const pairTripTicks = tripTimeAxisTicks(pairTripMax, pairH);

  return (
    <div className={`relative ${sharedMode ? '' : expanded ? 'mt-2 mb-4' : underHeading ? 'mb-1' : 'mt-6 mb-4'}`}>
      {allowExpand && !expanded && <ExpandButton label={EXPAND_SCHEDULE_LABEL} onClick={() => setIsExpanded(true)} />}
      <div
        className={`relative ${expanded ? 'pt-1' : underHeading ? '' : 'pt-5'} ${interactive ? `${CURSOR_POINTER} select-none` : ''}`}
        onClick={handleClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        >
        {expanded && <FullDayPeriodBands className="inset-x-0 top-1 bottom-0" />}
        {yAxis && <AxisOverlay ticks={yAxis} height={H} className="top-1" />}
        {/* #1819 (CIV-2949): a frequency chart's hovered hour shows beside the period name, not in a hover text. */}
        <HoveredPeriodName period={activeLabelKey} hour={hourTitle ? null : hoveredHour} className={`absolute top-0 ${allowExpand ? 'right-7' : 'right-0'}`} />
        {/* Hover region highlight — visible on light bg. It starts below the label row
            (the top padding), so the period label sits above it, not inside it. */}
        {bands?.map((band, i) => (
          <div
            key={i}
            data-testid="sparkline-hover-band"
            className={`absolute ${expanded ? 'top-1' : 'top-5'} bottom-0 rounded-sm pointer-events-none`}
            style={{
              left: `${band.left * 100}%`,
              width: `${band.width * 100}%`,
              background: 'var(--bg-btn-hover)',
            }}
          />
        ))}
        <SparkColumns className="relative z-10" height={H} columns={HOURS.map((h): SparkColumn => {
            const hw = displayedByHour[h];
            const hasValue = hw != null;
            const barH = sparklineBarHeight(hw, maxFreq, H);
            const isTooltipHover = sharedMode ? sharedHour === h : (hoveredHour === h || hoveredTripHour === h);
            const segments = stackedByHour?.[h] ?? [];
            const segmentTotalFreq = combinedPerMinute(segments.map(segment => segment.headway));
            // One rule for every hour with trips (CIV-497): its colour (tier, or branch colours when
            // stacked), faded outside the selected period. Hours with no trips draw no bar.
            // CIV-6065: the tier is the one of the figure the bar shows, never of a single longer gap.
            const barColor = hasValue ? colorByHour?.[h] ?? headwayToTierColor(hw, colorMode) : undefined;
            const opacity = !hasValue ? undefined : BAR_OPACITY[hourBarEmphasis(h, activePeriodKey, litPeriod)];
            // CIV-4882: trips but no gap figure: the smallest bar, no-tier grey, its trip count as the title.
            const tripsOnly = !hasValue && (tripsByHour?.[h] ?? 0) > 0 ? tripsByHour![h] : 0;
            return {
              key: h,
              hovered: isTooltipHover && hasValue,
              title: hasValue && !expanded && hourTitle ? hourTitle(h) : tripsOnly > 0 && !expanded ? countOf(tripsOnly, 'trip') : undefined,
              bar: (
                <>
                  {tripsOnly > 0 && (
                    <div
                      data-testid="sparkline-trips-only"
                      aria-label={countOf(tripsOnly, 'trip')}
                      style={{ height: sparklineFloorHeight(H), background: headwayToTierColor(null, colorMode) }}
                      className={`${barShape} ${BAR_OPACITY[hourBarEmphasis(h, activePeriodKey, litPeriod)]}`}
                    />
                  )}
                  {hasValue && (
                    segments.length > 0 && segmentTotalFreq > 0 ? (
                      <div className={`${barShape} flex flex-col-reverse overflow-hidden transition-opacity ${TRANSITION_INSTANT} ${isTooltipHover ? 'opacity-100' : opacity}`}>
                        {/* Keyed by position too: two branches can share a name (TTC 51's "Donlands via Laird"). */}
                        {segments.map((segment, i) => (
                          <div
                            key={`${segment.label}-${i}`}
                            className={segment.faded ? 'opacity-40' : undefined}
                            style={{ height: Math.max(2, barH * ((1 / segment.headway) / segmentTotalFreq)), background: segment.color }}
                          />
                        ))}
                      </div>
                    ) : (
                      <SparkBar height={barH} color={barColor!} shape={barShape} opacity={opacity} hovered={isTooltipHover} />
                    )
                  )}
                </>
              ),
            };
          })}
        />

      </div>
      {expanded && !sharedMode && (
        // Directly under the frequency chart, the same height, on the same hour columns; one row of
        // clock labels under both (CIV-510).
        <TripTimeStrip
          series={tripTime}
          height={H}
          // Two-way hover (CIV-505): an hour hovered in either chart lights the same column in both.
          hoveredHour={hoveredTripHour ?? hoveredHour}
          onHourHover={setHoveredTripHour}
        />
      )}
      {!sharedMode && <div className="flex gap-px mt-1">
        {HOURS.map(h => (
          <div key={h} className="flex-1 min-w-0 text-center">
            {(expanded || HOUR_LABELS[h]) && (
              expanded ? (
                // Every third hour only, so the 12px clock labels don't collide.
                <span className={`${AXIS_LABEL} whitespace-nowrap ${(h - HOURS[0]) % 3 === 0 ? '' : 'hidden'}`}>
                  {formatClock(h * 60)}
                </span>
              ) : (
                <span className="text-xs text-[var(--text-dim)] whitespace-nowrap">{HOUR_LABELS[h]}</span>
              )
            )}
          </div>
        ))}
      </div>}
      {(stackedLegend.length > 0 || reserveStackedLegendSpace) && (
        // CIV-3803: the clock times label the bars, so they sit directly under them and the branch names follow as a key.
        <ChartLegend items={stackedLegend} invisible={legendInvisible} />
      )}
      {hourRows.length > 0 && (
        // CIV-7391: the card chart's figures for a screen reader, in the card's own words.
        <div className="sr-only">
          <DataTable
            caption={title}
            rows={hourRows}
            rowKey={row => row.hour}
            columns={[
              { key: 'time', header: TIME_LABEL, rowHeader: true, sortable: false, cell: row => formatClock(row.hour * 60) },
              { key: 'figure', header: FREQUENCY_LABEL, sortable: false, cell: row => row.figure },
            ]}
          />
        </div>
      )}
      {expanded && !sharedMode && (
        // Screen-reader text only (no visible readout, no browser tooltip in the full-day view): the
        // hovered hour's frequency and trip time, each in its existing wording.
        <div className="sr-only" aria-live="polite">
          {readoutHour != null && displayedByHour[readoutHour] != null && (
            <div>{formatHourTitle(readoutHour, displayedByHour[readoutHour]!)}</div>
          )}
          {readoutHour != null && tripTime?.byHour[readoutHour] != null && (
            <div>{formatTripTimeTitle(readoutHour, tripTime.byHour[readoutHour]!)}</div>
          )}
        </div>
      )}
      {allowExpand && !expanded && isExpanded && (
        <ExpandDialog
          title={titleLabel ? <RouteTitleName label={titleLabel} /> : title}
          note={ALL_PERIODS_SHOWN_NOTE}
          ariaLabel={`${title} full-day schedule`}
          closeLabel={closeLabel(CLOSE_PLACES.schedule)}
          onClose={closeExpanded}
          width={EXPAND_DIALOG_WIDE_WIDTH}
        >
            {directionOptions && directionOptions.length > 1 && !bothDirections && (
              <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={SCHEDULE_DIRECTION_LABEL}>
                {directionOptions.map(option => (
                  <Pill
                    key={option.key}
                    tone="glass"
                    size="segment"
                    selected={expandedDirection === option.key}
                    onClick={() => setPickedDirection(option.key)}
                  >
                    {option.label}
                  </Pill>
                ))}
              </div>
            )}
            <>
                {(() => {
                  const loop = gridBlocks.some(option => option.tripTime?.loop);
                  // Each chart's title sits right above it, with the hovered hour's own reading at the other end of the same
                  // line, so nothing jumps and no line is left empty. #1820 (Ryan, 2026-11-25: "Actually 1", then "1" to
                  // "5 AM: every 15 min"): the line names the hour, in the hover's own words (formatHourTitle), never the
                  // hour's period, so one hour's figure ("Overnight every 15 min" on a route with no overnight service)
                  // never reads as the period's.
                  const titleRow = (title: string, value: string, testId: string) => (
                    <div className={`flex items-baseline justify-between gap-2 leading-4 ${CHART_HEADING} ${HEADING_GAP}`} data-testid={testId}>
                      <span>{title}</span>
                      <span className="text-[var(--text-muted)]" aria-hidden="true" data-testid="full-day-chart-value">{value}</span>
                    </div>
                  );
                  const frequencyCell = (option: typeof gridBlocks[number]) => {
                    const hw = modalHour != null ? option.byHour[modalHour] : null;
                    return (
                      <div className={`relative pl-11 ${LAST_LABEL_ROOM}`} data-testid="full-day-frequency-cell">
                        {titleRow(FREQUENCY_LABEL, hw != null && modalHour != null ? formatHourTitle(modalHour, hw) : '', 'full-day-frequency-heading')}
                        {pairFreqTicks.length > 0 && <div className={`mb-2 ${UNIT_LINE}`} data-testid="full-day-frequency-unit">{TRIPS_PER_HOUR_LABEL}</div>}
                        <HeadwaySparkline
                          byHour={option.byHour}
                          // CIV-3754: a direction's bars stack by service pattern; the key goes under the clock times below.
                          stackedByHour={option.stackedByHour}
                          legendStackedByHour={{}}
                          period="all"
                          onPeriodChange={() => {}}
                          onPeriodHover={onPeriodHover}
                          onHourHover={onHourHover}
                          title={title}
                          expanded
                          scaleMaxFreq={pairMaxFreq}
                          sharedHour={modalHour}
                          onSharedHour={setModalHour}
                          yAxis={pairFreqTicks}
                        />
                        <ClockLabels />
                        {option.stackedLegend && option.stackedLegend.length > 0 && <ChartLegend items={option.stackedLegend} testId="full-day-frequency-legend" />}
                      </div>
                    );
                  };
                  const tripTimeCell = (option: typeof gridBlocks[number]) => {
                    if (!HOURS.some(h => option.tripTime?.byHour[h] != null)) return null;
                    const tt = modalHour != null ? option.tripTime?.byHour[modalHour] : null;
                    return (
                      <div className={`relative pl-11 ${LAST_LABEL_ROOM}`} data-testid="full-day-trip-time-cell">
                        <TripTimeStrip
                          above={<>
                            {titleRow(tripTimeHeading(loop), tt != null && modalHour != null ? formatTripTimeTitle(modalHour, tt) : '', 'full-day-trip-time-heading')}
                            {/* The frequency chart's unit line has no twin here: an empty line of the same size keeps the two charts level. */}
                            {pairFreqTicks.length > 0 && <div className={`mb-2 ${UNIT_LINE} invisible`} aria-hidden="true">{TRIPS_PER_HOUR_LABEL}</div>}
                          </>}
                          series={option.tripTime}
                          height={pairH}
                          hoveredHour={modalHour}
                          onHourHover={setModalHour}
                          className=""
                          labelClassName="hidden"
                          barsClassName=""
                          scaleMax={pairTripMax}
                          axis={pairTripTicks}
                          bands
                          stackByHour={option.tripStack}
                        />
                        <ClockLabels />
                        {option.tripLegend && option.tripLegend.length > 0 && <ChartLegend items={option.tripLegend} testId="full-day-trip-time-legend" />}
                      </div>
                    );
                  };
                  const directionLabel = (option: typeof gridBlocks[number]) => bothDirections && (
                    <div className={`${HEADING_GAP} text-sm font-black text-[var(--text-primary)]`}>{option.label}</div>
                  );
                  return (
                    // A row per direction, Frequency beside Trip time, on plain bands (Ryan, CIV-1094). On a phone the two stack.
                    <div className="mt-3 flex flex-col gap-y-4" data-testid="full-day-grid">
                      {gridBlocks.map(option => (
                        <div key={option.key} data-testid="full-day-direction">
                          {directionLabel(option)}
                          <div className="grid grid-cols-1 gap-y-3 sm:grid-cols-2 sm:gap-x-4">
                            {frequencyCell(option)}
                            {tripTimeCell(option)}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
                {/* Screen-reader text only: the hovered hour once, then each direction's frequency and
                    trip time in their existing wording. Nothing visible, so the dialog reserves no space. */}
                <div className="sr-only" aria-live="polite" data-testid="full-day-readout">
                  {modalHour != null && gridBlocks.some(option => option.byHour[modalHour] != null || option.tripTime?.byHour[modalHour] != null) && (
                    <>
                      <div>{formatClock(modalHour * 60)}</div>
                      {gridBlocks.map(option => {
                        const hw = option.byHour[modalHour];
                        const tt = option.tripTime?.byHour[modalHour];
                        if (hw == null && tt == null) return null;
                        return (
                          <div key={option.key}>
                            {option.label ? `${option.label}: ` : ''}{[hw != null ? headwayEvery(hw) : null, tt != null ? tripTimeAbout(tt) : null].filter(Boolean).join('; ')}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              </>
        </ExpandDialog>
      )}
    </div>
  );
}

// Legacy period-based export kept for any callers that still use it

/**
 * CIV-2973: the route card's chart for a count by hour (Studio Fleet's vehicles by time of day) instead of a frequency.
 * The chart's bars are trips per hour (1 / headway), so a count draws as 60 / count, in one colour, never expandable: none
 * of the chart's frequency wording ("every N min") can read a count. Hover text comes from `hourTitle`.
 */
export function CountSparkline({ countByHour, color, ...rest }: Pick<HourlySparklineProps, 'period' | 'title' | 'hourTitle' | 'onPeriodChange' | 'onHourHover' | 'periodOnHoverOnly' | 'underHeading'> & {
  countByHour: Record<number, number | null>;
  /** One colour, or each hour's by its value (Live's late share by the lateness steps, CIV-3159). */
  color: string | ((value: number, hour: number) => string);
  /** The counted thing ("buses"); kept for callers, the hover text names it. */
  label?: string;
}) {
  // CIV-3159 (Ryan: "redesign the sparkline here to be more like the one on the main map"): the card chart's own bars,
  // the same width, spacing, height, baseline and label row; only the values and the colour scale are the caller's.
  const byHour: Record<number, number | null> = {};
  const colorByHour: Record<number, string> = {};
  for (const [h, n] of Object.entries(countByHour)) {
    byHour[+h] = n ? 60 / n : null;
    if (n) colorByHour[+h] = typeof color === 'function' ? color(n, +h) : color;
  }
  return <HeadwaySparkline {...rest} byHour={byHour} colorByHour={colorByHour} />;
}
