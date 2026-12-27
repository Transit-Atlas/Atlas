import { RouteListColumns, RouteListHeader } from '../../components/RouteListRow';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { MAP_COLOURS_LABEL, TIME_LABEL } from '../../../shared/noticeCopy';
import { vehiclesWord } from '../../../shared/modeVehicles';
import { RouteTitleName } from '../../components/RouteRowName';
import MapKey from '../../components/ui/MapKey';
import { dashedLineSwatch, CARD_NOTICE } from '../../styles';
import { PanelBody } from '../../components/ui/Panel';
import { StudioRouteSearch, useStudioSearchOpen } from './StudioSearch';
import StudioPanel from '../../components/ui/WidePanel';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { ViewLoadingPill } from '../../components/ViewLoadingPanel';
import { MapLegendCard } from '../../components/ui/MapLegendCard';
import { CardBodyText, CardSectionLabel, SidebarCardHeader, SidebarCardHeaderBlock, SidebarCardSection, SidebarCardShell } from '../../components/Interval/cardUi';
import CardRouteList from '../../components/Interval/CardRouteList';
import { usePageMapOverlay, type MapPick } from '../../context/PageMapOverlay';
import { useStudioMapFrame } from '../../context/StudioMapFrame';
import { PERIOD_KEYS, PERIOD_LABELS, type PeriodKey } from '../../../shared/config';
import { periodChoices, timeChipContent, timeChipLabel, timeChipValue } from '../../components/Interval/pickers';
import { useStudioTimeSetting, type StudioTime } from './useStudioTime';
import { PAGE_NAMES } from '../../../shared/pageNames';
import { capitalizeFirst } from '../../../shared/headwayText';
import { dateRange, shortDate } from '../../../shared/dateText';
import { dayInSentence, dayPlural } from '../../../shared/dayTypes';
import { joinList } from '../../../shared/overflowText';
import { pairedStudioFile, studioBeforeAfterDevUrl, studioSeason, type StudioBeforeAfterFile, type StudioRouteChange } from '../../../shared/studioBeforeAfter';
import { agencyScheduledByHour, fleetChartDay, studioVehiclesDevUrl, type StudioDay, type StudioVehiclesFile } from '../../../shared/studioVehicles';
import { STUDIO_CHANGES_TEXT, STUDIO_MAP_TEXT, STUDIO_REDESIGN_TEXT, fleetHourCountText, fleetNetworkText, fleetNetworkTitle, fleetPeriodCountText, notOnTripRows, scheduledAtText, scheduledVehiclesNote } from '../../../shared/studioWording';
import { useNetworkByHour } from './useNetworkByHour';
import type { NetworkByHourBody } from '../../../shared/liveNetworkByHour';
import { AgencyPageHeader } from '../../components/Interval/agencyCard/AgencyCardHeader';
import { CARD_NOTE, MAP_APP_PAGE, MAP_APP_PAGE_COLUMN } from '../../styles';
import { PageTitle } from '../../components/ui/PageTitle';
import SplitBar from '../../components/charts/SplitBar';
import DataTable from '../../components/ui/DataTable';
import { countText } from '../../../shared/numberText';
import { useAgencies } from '../../hooks/useAgencies';
import { NOW_PERIOD, getNowPeriodForTimezone, useNowPeriodWithin } from '../../utils/nowPeriod';
import { CountSparkline, HeadwaySparkline } from '../../components/Interval/HeadwaySparkline';
import { HOUR_TO_PERIOD, periodValuesByHour, sparklineHourOf } from '../../../shared/sparklinePeriods';
import { hourChartMaxFreq } from '../../../shared/hourChartModel';
import { SPARKLINE_HOURS } from '../../../shared/config';
import type { HeadwayByHour } from '../../../shared/routeProperties';
import { StudioRouteTable, periodCell, routeTitle } from './StudioRouteTable';
import { CHANGE_COLOR, DEFAULT_PERIOD, IMPACT_KEYS, agencyFleet, modesFor, impactGroups, rowChange, scheduledNowFigures, studioMapLines, type ImpactKey, type ImpactRoute } from './fleetModel';
import StudioChips, { type StudioMenu } from './StudioChips';
import { useDevFile } from './useDevFile';
import { useAgencyNow } from './useAgencyNow';
import { useNetworkInService, type NetworkCount } from './useNetworkInService';
import FleetModePanel from './FleetModeTable';
import { fleetByMode, fleetModes } from './fleetModes';

/**
 * Fleet (CIV-1828, a placeholder name) and Schedules, two pages of Atlas Studio on the main map (CIV-1922: Fleet
 * leads with the fleet, Schedules is its own page). Fleet: the agency's buses needed; it has no one-route view (CIV-3256).
 * Schedules: how the agency's schedule changed between two files
 * (CIV-1715, CIV-1806). The sidebar is
 * the main map's card (Panel sidebar), the map draws through the page overlay, the key sits in the map's key slot.
 * Local only (FEATURES.studio): both files come from scripts run on this Mac and are served by the Vite dev server.
 */

const T = STUDIO_MAP_TEXT;
const C = STUDIO_CHANGES_TEXT;

/**
 * CIV-3846: a schedule's hour chart, the route card's own bars (routeCardHourSeries, carried in the file as byHour). A file
 * from before CIV-3846 has no byHour and keeps each hour at its time of day's figure.
 */
export function studioDayByHour(d: StudioRouteChange['before']): HeadwayByHour {
  if (!d?.byHour) return periodValuesByHour(d?.headway ?? {});
  return Object.fromEntries(SPARKLINE_HOURS.map(h => [h, d.byHour![String(h)] ?? null]));
}

/**
 * CIV-2182 (summary first, Ryan picked 1), the route card: the route card's frequency chart (HeadwaySparkline) for each schedule, one
 * above the other on one scale, the top bar's time of day lit. Each hour reads the route card's bar for it (studioDayByHour).
 */
function ScheduleSparklines({ change, period, beforeDate, afterDate }: { change: StudioRouteChange; period: PeriodKey; beforeDate: string; afterDate: string }) {
  const byHour = (d: StudioRouteChange['before']): HeadwayByHour => studioDayByHour(d);
  const sides = [{ date: beforeDate, hours: byHour(change.before) }, { date: afterDate, hours: byHour(change.after) }];
  const scaleMaxFreq = hourChartMaxFreq(sides.map(x => x.hours), SPARKLINE_HOURS) || undefined;
  return (
    <>
      {sides.map(x => <div key={x.date} className="mt-3"><CardSectionLabel className="!mb-0">{dateRange(x.date, x.date)}</CardSectionLabel><HeadwaySparkline byHour={x.hours} period={period} title={dateRange(x.date, x.date)} scaleMaxFreq={scaleMaxFreq} /></div>)}
    </>
  );
}

/**
 * The open route's section in its Schedules card: its change table and charts where it has one, and otherwise (a route
 * compared unchanged, which has no change entry) the one line saying so between the two dates, under the card's usual
 * header. A route the comparison did not find unchanged (in neither schedule, changed only on a day this page does not
 * show, or renamed since) gets no section: the line would claim a comparison that never happened, so the card keeps
 * its header only.
 */
export function ScheduleRouteSection({ change, routeInSchedules, beforeDate, afterDate, period }: { change: StudioRouteChange | null; routeInSchedules: boolean; beforeDate: string; afterDate: string; period: PeriodKey }) {
  if (!change && !routeInSchedules) return null;
  return (
    <SidebarCardSection label={PAGE_NAMES.studioSchedules}>
      {change ? (
        <>
          <StudioRouteTable change={change} beforeDate={beforeDate} afterDate={afterDate} period={period} />
          <ScheduleSparklines change={change} period={period} beforeDate={beforeDate} afterDate={afterDate} />
        </>
      ) : (
        <CardBodyText>{C.noChanges(shortDate(beforeDate) ?? beforeDate, shortDate(afterDate) ?? afterDate)}</CardBodyText>
      )}
    </SidebarCardSection>
  );
}

/**
 * Fleet's agency figures table: "In service" (Live's vehicles on the road now; the caller passes it only while the Time
 * choice is Now) and "Scheduled" at the shown time of day. A row with no figure is left out, never a dash.
 */
export function FleetNowTable({ modes, runningNow, scheduled, period, scheduledHour = null, onRowHover }: { /** The part of the day `scheduled` is for, which its hover names. */ period?: PeriodKey; /** The clock hour `scheduled` is for, where it is that hour's own count (CIV-6391). */ scheduledHour?: number | null; modes: readonly number[] | undefined; runningNow: NetworkCount | null; scheduled: number | null; /** CIV-3319: the hovered row's key (null when none), for the chart above to follow. */ onRowHover?: (key: string | null) => void }) {
  const N = fleetNetworkText(modes);
  const R = STUDIO_REDESIGN_TEXT;
  // A row with no figure is left out, never a dash (CIV-2182: no placeholder reaches Ryan).
  // CIV-2939 (Ryan, 2026-11-25: "1"): vehicles reporting a position with no trip, quieter rows straight under "In service
  // now", only where the feed reports any (never 0) and never added into a total. CIV-3317 (#2001; Ryan, 2026-11-29):
  // "not on a trip" and "at garages" keep their own lines, their figures right-aligned in the count column.
  const quiet = new Set(['noTrip', 'atGarage']);
  const rows = [
    { key: 'live', label: N.inServiceNow, n: runningNow?.onTrip ?? null },
    ...(runningNow?.noTrip == null ? [] : notOnTripRows(runningNow.noTrip, runningNow.atGarage)),
    { key: 'now', label: R.scheduledNow, n: scheduled },
  ].flatMap(r => (r.n == null ? [] : [{ key: r.key, label: r.label, value: countText(r.n) }]));
  if (!rows.length) return null;
  const table = (
    <DataTable caption={fleetNetworkTitle(modes)} layout="fill" rows={rows} rowKey={r => r.key} rowMuted={r => quiet.has(r.key)} columns={[
      { key: 'label', header: TIME_LABEL, rowHeader: true, width: 9, className: 'font-normal', cell: r => (r.key === 'now' && period ? <span title={scheduledAtText(period, scheduledHour)}>{r.label}</span> : r.label) },
      { key: 'value', header: <span className="block text-right">{N.count}</span>, className: 'text-right', cell: r => r.value },
    ]} />
  );
  if (!onRowHover) return table;
  // The body rows are `rows` in order, so a hovered row's place gives its key.
  const over = (e: MouseEvent) => {
    const tr = (e.target as HTMLElement).closest('tbody tr');
    onRowHover(tr?.parentElement ? rows[[...tr.parentElement.children].indexOf(tr)]?.key ?? null : null);
  };
  return <div onMouseOver={over} onMouseLeave={() => onRowHover(null)}>{table}</div>;
}

/**
 * CIV-2182 "now" design (Ryan: a sparkline of the vehicles the schedule needs in each period, like the frequency
 * sparkline): the route card's frequency chart, each hour's bar the whole agency's vehicles for its time of day, the top
 * bar's time of day lit. Bar heights scale with the count (the chart's height is trips per hour, so 60 / count).
 * CIV-3319 (Ryan, 2026-12-01, round 4 "1", round 5 "1"): one chart, at the top of the panel above the rows, where the
 * route card's chart sits; no heading of its own (the agency card's top heads the panel).
 * Hovering a row switches it to that row's count through the day, where `rowCountsByHour` has one (CIV-3763 adds the
 * recorder's hourly counts); a row with none, or no hover, shows the schedule.
 */
/**
 * CIV-3763: each Fleet row's hourly series for the chart (rows keyed as FleetNowTable keys them), from the recorder's counts
 * through a past service day; its line under the chart reads "230 not on a trip at 2 PM" (fleetHourCountText).
 */
function rowCountsByHour(body: NetworkByHourBody | null, modes: readonly number[] | undefined) {
  if (!body) return undefined;
  const series = (pick: (c: NetworkByHourBody['hours'][number]) => number | undefined) =>
    Object.fromEntries(Object.entries(body.hours).flatMap(([h, c]) => { const n = pick(c); return n == null ? [] : [[Number(h), n]]; })) as Record<number, number>;
  const date = shortDate(body.date);
  const row = (label: string, byHour: Record<number, number>) =>
    ({ byHour, hourTitle: (h: number) => (byHour[h] == null ? undefined : fleetHourCountText(byHour[h], label, h, date)) });
  const [noTrip, atGarage] = notOnTripRows(0, 1);
  return {
    live: row(fleetNetworkText(modes).inServiceNow, series(c => c.onTrip)),
    noTrip: row(noTrip.label, series(c => c.noTrip)),
    atGarage: row(atGarage.label, series(c => c.atGarage)),
  };
}

/** A hovered row's line with no hour under the pointer: its first reading in the picked time of day. */
const rowPeriodLine = (row: { byHour: Record<number, number>; hourTitle: (h: number) => string | undefined }, period: PeriodKey) => {
  const h = Object.keys(HOUR_TO_PERIOD).map(Number).find(x => HOUR_TO_PERIOD[x] === period && row.byHour[x] != null);
  return h == null ? undefined : row.hourTitle(h);
};

export function FleetNowPanel({ vehicles, period, setPeriod, modes, runningNow, scheduled, scheduledHour = null, day = 'Weekday', rowCountsByHour }: { scheduledHour?: number | null; /** The day the chart and its line read (fleetChartDay, CIV-6391). */ day?: StudioDay; vehicles: StudioVehiclesFile; period: PeriodKey; setPeriod: (p: PeriodKey) => void; modes: readonly number[] | undefined; runningNow: NetworkCount | null; scheduled: number | null; rowCountsByHour?: Partial<Record<string, { byHour: Record<number, number>; hourTitle: (h: number) => string | undefined }>> }) {
  const word = vehiclesWord(modes);
  // The vehicles the schedule runs (as the MCP's scheduledNow), not those its own frequencies would need (implied).
  const counts = Object.fromEntries(PERIOD_KEYS.map(p => [p, agencyFleet(vehicles, p, day)?.scheduled ?? null])) as Record<PeriodKey, number | null>;
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const periodLine = (p: PeriodKey) => (counts[p] == null ? undefined : fleetPeriodCountText(p, counts[p]!, word));
  const rowSeries = hoveredRow ? rowCountsByHour?.[hoveredRow] : undefined;
  // Each hour's own figure where the file has them (at half past the hour), else its time of day's figure, as before.
  const hourly = agencyScheduledByHour(vehicles, day);
  const fallbackByHour = periodValuesByHour(counts);
  const chartByHour = Object.fromEntries(SPARKLINE_HOURS.map(h => [h, hourly[h] ?? fallbackByHour[h]]));
  const hourTitle = rowSeries?.hourTitle ?? ((h: number) => { const n = hourly[h]; return n != null ? fleetHourCountText(n, word, h) : periodLine(HOUR_TO_PERIOD[h] as PeriodKey); });
  // One figure only (scheduled, already said by the chart line): the table would repeat it, so it goes. With the table
  // showing its figures the line stays blank until a hover, for the same reason; the chart's period name likewise
  // shows only on hover, as the Time choice at the top already names the time.
  const showTable = runningNow?.onTrip != null || scheduled == null;
  // CIV-6532: at Now the one figure is the clock hour's own count (scheduledHour), so the line at rest gives that hour, as the
  // table's Scheduled row does; elsewhere it gives the part of the day's.
  const restLine = () => (scheduledHour != null ? hourTitle(sparklineHourOf(scheduledHour)) : periodLine(period));
  const line = hoverHour != null ? hourTitle(hoverHour) : rowSeries ? rowPeriodLine(rowSeries, period) : showTable ? undefined : restLine();
  return (
    <>
      {/* Ryan: "Sparkline doesnt have the hover function tho": the route card's hover (onPeriodChange makes it interactive), the
          hovered time of day's count read out under it, and a click picks that time of day in the top bar. */}
      <CountSparkline countByHour={rowSeries?.byHour ?? chartByHour} color={CHANGE_COLOR.same} label={word} period={period} periodOnHoverOnly title={STUDIO_REDESIGN_TEXT.scheduledByPeriod} hourTitle={hourTitle} onPeriodChange={p => setPeriod(p as PeriodKey)} onHourHover={setHoverHour} />
      <p className={`m-0 mb-2 ${CARD_NOTE}`} aria-live="polite">{line ?? '\u00a0'}</p>
      {showTable && <FleetNowTable modes={modes} runningNow={runningNow} scheduled={scheduled} period={period} scheduledHour={scheduledHour} onRowHover={setHoveredRow} />}
      {/* CIV-2016: the scheduled figures are Atlas's, without the agency's spares (the MCP's buses_needed says the same). */}
      <p className={`m-0 mt-2 ${CARD_NOTICE}`}>{scheduledVehiclesNote(word)}</p>
    </>
  );
}

/**
 * One list row (CIV-3175): the route, then one line per impacted time of day with both dates' figures (the shared columns,
 * the change's dot by the newer one), so each named time of day keeps its before and after.
 */
function impactRow(file: StudioBeforeAfterFile, { change, periods }: ImpactRoute) {
  const dates = ['', dateRange(file.before.date, file.before.date), dateRange(file.after.date, file.after.date)];
  const value = (
    <span className="flex flex-col items-end gap-1">
      {periods.map(p => {
        const [before, after] = (['before', 'after'] as const).map(side => periodCell(change[side], p));
        const dot = rowChange(file, change, { key: p });
        return <RouteListColumns key={p} notesBelow={dates} cells={[{ main: PERIOD_LABELS[p] }, before, { ...after, dot: dot ? CHANGE_COLOR[dot] : undefined }]} />;
      })}
    </span>
  );
  return { key: change.route, route: routeTitle(change), value };
}

/**
 * CIV-2182 (Ryan, 2026-11-23: "Yes i think but need to see a mokc up"; picked 1, summary first, 2026-11-27): Schedules opens on
 * one bar counting each kind of change; a part of the bar (or its legend) opens that kind's routes, a route opens its card.
 * CIV-3175: the groups cover the whole day (impactGroups), one list per impact, each row naming its times of day.
 */
function SummaryChanges({ file, onPick, only }: { file: StudioBeforeAfterFile; onPick: (r: string) => void; /** CIV-6087: the routes of the picked mode pill in the card's top, null for all. */ only: ReadonlySet<string> | null }) {
  const [open, setOpen] = useState<ImpactKey | null>(null);
  const groups = useMemo(() => {
    const all = impactGroups(file);
    return only ? Object.fromEntries(IMPACT_KEYS.map(k => [k, all[k].filter(r => only.has(r.change.route))])) as typeof all : all;
  }, [file, only]);
  const R = STUDIO_REDESIGN_TEXT;
  const colour: Record<ImpactKey, string> = { improved: CHANGE_COLOR.more, reduced: CHANGE_COLOR.less, added: 'var(--accent)', removed: CHANGE_COLOR.none };
  if (open) {
    return (
      <section aria-label={R.summary[open](groups[open].length)} className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 pt-1"><SidebarCardHeader back={{ to: R.allChanges, onClick: () => setOpen(null) }} title={R.summary[open](groups[open].length)} /></div>
        <RouteListHeader label="" columns={['', dateRange(file.before.date, file.before.date), dateRange(file.after.date, file.after.date)]} />
        <PanelBody className="pb-2"><CardRouteList onSelect={onPick} rows={groups[open].map(r => impactRow(file, r))} /></PanelBody>
      </section>
    );
  }
  const keys = IMPACT_KEYS.filter(k => groups[k].length > 0);
  const unchangedCount = only ? file.unchanged.filter(r => only.has(r)).length : file.unchanged.length;
  return (
    <div className="px-4 pb-3">
      <SplitBar label={R.summaryLabel} onPick={k => setOpen(k as ImpactKey)} segments={keys.map(k => ({
        key: k, value: groups[k].length, fill: colour[k], sentence: R.summary[k](groups[k].length), legend: R.summary[k](groups[k].length),
      }))} />
      {unchangedCount > 0 && <CardBodyText>{C.unchangedCount(unchangedCount)}</CardBodyText>}
      {/* CIV-4612 (Ryan picked 2: "Studio builds a real before-and-after for one agency on /studio/schedules"): every changed
          route listed under the bar, one list per kind of change with both schedules' figures (the MCP's schedule_changes
          reads the same file and pairing); the bar's parts still open one list on its own. */}
      {keys.map(k => (
        <section key={k} aria-label={R.summary[k](groups[k].length)} className="mt-4 -mx-4">
          <RouteListHeader label={R.summary[k](groups[k].length)} columns={['', dateRange(file.before.date, file.before.date), dateRange(file.after.date, file.after.date)]} />
          <CardRouteList onSelect={onPick} rows={groups[k].map(r => impactRow(file, r))} />
        </section>
      ))}
    </div>
  );
}

/** The map key in the regular map's key card and slot, bottom left above the footer (CIV-1821). */
function FleetMapKey({ beforeDate, afterDate }: { beforeDate: string; afterDate: string }) {
  const steps = (['more', 'less', 'same', 'none'] as const).map(k => ({ color: CHANGE_COLOR[k], label: T[k], className: 'text-xs text-[var(--text-primary)]' }));
  // CIV-1827: which line is which schedule, by its date (the change list's headers).
  const grey = CHANGE_COLOR.same;
  const sides = [
    { color: grey, label: dateRange(afterDate, afterDate), className: 'text-xs text-[var(--text-primary)]', swatchClassName: 'w-5' },
    { ...dashedLineSwatch(grey), label: dateRange(beforeDate, beforeDate), className: 'text-xs text-[var(--text-primary)]' },
  ];
  return (
    <MapLegendCard label={MAP_COLOURS_LABEL}>
      <CardSectionLabel className="!mb-1.5">{T.keyTitle}</CardSectionLabel>
      <MapKey stepsClassName="grid grid-cols-2 gap-x-2 gap-y-0.5" steps={steps} />
      <MapKey stepsClassName="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5" steps={sides} />
    </MapLegendCard>
  );
}

/** Which of the two pages this is. */
export type FleetView = 'fleet' | 'schedules';

export interface FleetProps extends StudioTime {
  /** Fleet, or the Schedules page that shares its map and data. */
  view?: FleetView;
  slug: string;
  /** The agency's short name. */
  agency: string;
  route: string | null;
  setRoute: (r: string | null) => void;
  /** Fleet only: where a search pick goes, since Fleet itself has no one-route view: the frame opens that route on Schedules, where it has something to show. */
  onOpenSchedulesRoute?: (route: string) => void;
  /** The agency menu, the shell's, first in the top bar. */
  agencyMenu: StudioMenu | null;
  headerPortal: Element | null;
  /** The sidebar card's place, from the Studio frame (useSidebarFrame), as History's panels. */
  frameStyle: React.CSSProperties;
}

export default function Fleet({ view = 'fleet', slug, agency, route, setRoute, onOpenSchedulesRoute, agencyMenu, headerPortal, frameStyle, time, setTime, showTime }: FleetProps) {
  const file = useDevFile<StudioBeforeAfterFile>(studioBeforeAfterDevUrl(slug));
  const vehicles = useDevFile<StudioVehiclesFile>(studioVehiclesDevUrl(slug));
  // CIV-3767 (#2084): Fleet opens on the agency's current time of day, as Studio Live does (the map's own clock), not always
  // midday; where that time of day has no figure here (or the clock is outside every time of day), midday, then the first it has.
  const { agencies } = useAgencies();
  // CIV-4422: Time opens on Now, which follows the clock; Now lists only times of day with figures, so outside them it reads
  // midday, then the first it has. Picking a time of day holds it.
  const [periodSetting, setPeriod] = useStudioTimeSetting<PeriodKey>({ time, setTime, showTime }, PERIOD_KEYS);
  // CIV-1868: a route written differently in the two schedules is one changed route (the MCP's pairing).
  const ready = useMemo(() => (file && file !== 'missing' ? pairedStudioFile(file) : null), [file]);
  // The times of day either file has figures for.
  const periods = PERIOD_KEYS.filter(k => (vehicles && vehicles !== 'missing' && vehicles.periods[k]?.length)
    || (ready && ready.changes.some(c => c.before?.headway[k] != null || c.after?.headway[k] != null)));
  const fallbackPeriod = periods.includes(DEFAULT_PERIOD) || !periods.length ? DEFAULT_PERIOD : periods[0];
  const timezone = agencies.find(a => a.slug === slug)?.timezone;
  const period = useNowPeriodWithin(periodSetting, periods.length ? periods : [DEFAULT_PERIOD], fallbackPeriod, timezone);
  useEffect(() => {
    if (periodSetting !== NOW_PERIOD && periods.length && !periods.includes(periodSetting)) setPeriod(fallbackPeriod);
  }, [periods.join(), periodSetting]); // eslint-disable-line react-hooks/exhaustive-deps
  const menus: (StudioMenu | null)[] = [
    agencyMenu,
    // CIV-2001 (Ryan chose 1): no Route chip; the top bar's search box finds a route (StudioSearch.tsx).
    periods.length ? { key: 'period', label: timeChipLabel(periodSetting === NOW_PERIOD, period), face: timeChipContent(periodSetting === NOW_PERIOD, period), picked: timeChipValue(periodSetting === NOW_PERIOD, period), value: periodSetting, options: periodChoices(periods, { timezone, within: { keys: periods, fallback: fallbackPeriod } }), onPick: k => setPeriod(k as PeriodKey | typeof NOW_PERIOD), panelClassName: 'w-56' } : null,
  ];
  return (
    <>
      <StudioChips container={headerPortal} menus={menus} />
      {/* The map's own loading pill while the file comes in (CIV-4705), then the shared empty line if there is none (CIV-1925 phase 4). */}
      {file == null && <ViewLoadingPill what={agency} />}
      {file === 'missing' && <StudioPanel style={frameStyle}><PanelEmpty>{C.noData}</PanelEmpty></StudioPanel>}
      {ready && <Body view={view} slug={slug} file={ready} vehicles={vehicles} agency={agency} period={period} setPeriod={setPeriod} isNow={periodSetting === NOW_PERIOD} route={route} setRoute={setRoute} onOpenSchedulesRoute={onOpenSchedulesRoute} frameStyle={frameStyle} />}
    </>
  );
}

function Body({ view, slug, file, vehicles, agency, period, setPeriod, isNow, route, setRoute, onOpenSchedulesRoute, frameStyle }: {
  view: FleetView; slug: string; file: StudioBeforeAfterFile; vehicles: StudioVehiclesFile | null | 'missing'; agency: string; period: PeriodKey; setPeriod: (p: PeriodKey) => void; /** The Time choice is Now (not a picked time of day): only then do live figures belong beside the scheduled ones. */ isNow: boolean; route: string | null; setRoute: (r: string | null) => void; onOpenSchedulesRoute?: (route: string) => void; frameStyle: React.CSSProperties;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  // CIV-2001: the top bar's search finds the routes this page draws (the Route chip's list); results take the panel's place.
  // On Fleet a pick opens the route on Schedules, the only one of the two pages that opens a route (CIV-3256 below).
  const searchOpen = useStudioSearchOpen();
  const onSearchPick = view === 'schedules' ? setRoute : (onOpenSchedulesRoute ?? setRoute);
  const searchRoutes = useMemo(() => [...new Set([...Object.keys(file.lines?.after ?? {}), ...Object.keys(file.lines?.before ?? {}), ...file.changes.map(c => c.route)])]
    .map(r => ({ route: r, longName: file.changes.find(c => c.route === r)?.name ?? null })), [file]);
  const fleet = useMemo(() => (vehicles && vehicles !== 'missing' ? agencyFleet(vehicles, period) : null), [vehicles, period]);
  // CIV-3256 (#1745; Ryan, 2026-11-29: "Yes option 1 remove it"): Fleet has no one-route view. Only Schedules opens a route;
  // on Fleet a route click leaves the network view as it is, and a route carried in from another page is dropped.
  const openRoute = view === 'schedules' ? route : null;
  const { agencies } = useAgencies();
  // CIV-6087: the mode pill picked in the card's top (the routes of that mode, null for all): Fleet's map and Schedules' list keep to them.
  const [modeRoutes, setModeRoutes] = useState<ReadonlySet<string> | null>(null);
  // CIV-6087: the whole of the agency card's top, as on Live and the main map (AgencyPageHeader).
  const agencyEntry = agencies.find(x => x.slug === slug) ?? null;
  // The agency's own "now", by the rules the MCP's clock reads: its service day and time of day, kept current (CIV-6205).
  const now = useAgencyNow(slug, agencies.find(a => a.slug === slug)?.timezone);
  const nowPeriod = (now?.period ?? getNowPeriodForTimezone(agencies.find(a => a.slug === slug)?.timezone)) as PeriodKey;
  // CIV-6391: the scheduled figure is the agency's own service day's (Saturday and Sunday from the file's `days`), whether Now
  // or a picked time of day; a file without that day's counts gives none, so the figure is left out, never another day's.
  const today = now?.day ?? null;
  const vehiclesReady = vehicles && vehicles !== 'missing' ? vehicles : null;
  const nowFleet = useMemo(() => (today && vehiclesReady && (PERIOD_KEYS as readonly string[]).includes(nowPeriod) ? agencyFleet(vehiclesReady, nowPeriod, today) : null), [today, vehiclesReady, nowPeriod]);
  const pickedFleet = useMemo(() => (today && vehiclesReady ? agencyFleet(vehiclesReady, period, today) : null), [today, vehiclesReady, period]);
  const scheduledOne = isNow ? (nowFleet?.scheduled ?? null) : (pickedFleet?.scheduled ?? null);
  const scheduledModes = !today || !vehiclesReady ? null
    : isNow ? (nowFleet ? fleetByMode(vehiclesReady, nowPeriod, today) : null)
    : fleetByMode(vehiclesReady, period, today);
  // While Time is Now, the current clock hour's own figure where the file has one (scheduledNowFigures), else the
  // period figures above; a picked time of day keeps its period figure, as before.
  const hourlyNow = isNow && vehicles && vehicles !== 'missing' ? scheduledNowFigures(vehicles, now ? { day: now.day, period: nowPeriod, clockHour: now.hour } : null, true) : null;
  const scheduledShown = hourlyNow?.total ?? scheduledOne;
  const scheduledModesShown = hourlyNow?.byMode ?? scheduledModes;
  // CIV-4421: an agency running more than one mode gets a row per mode, with no combined total (FleetModeTable.tsx).
  const splitModes = useMemo(() => (vehicles && vehicles !== 'missing' ? fleetModes(vehicles) : []), [vehicles]);
  // CIV-2939: every vehicle on the road now, the recorder's whole-network count; read only while Time is Now, so a
  // picked time of day never shows today's live vehicles as if they belonged to it.
  const runningNow = useNetworkInService(slug, view === 'fleet' && isNow);
  // CIV-3763: the counts through the agency's last complete service day of today's day type, for the chart's row hover.
  const networkByHour = useNetworkByHour(slug, view === 'fleet' && isNow, now?.serviceDate ?? null);
  // The words follow the modes even at a time of day with no service (CIV-2002).
  const agencyModes = fleet?.modes ?? (vehicles && vehicles !== 'missing' ? modesFor(vehicles, null) : undefined);
  // Fleet's map has no change story: the newer schedule's lines in one colour (its route list is Schedules').
  const lines = useMemo(() => {
    const all = studioMapLines(file, period, openRoute);
    const shown = modeRoutes ? all.filter(l => modeRoutes.has(l.route ?? '')) : all;
    return view === 'schedules' ? shown : shown.filter(l => !l.dashed).map(l => ({ ...l, color: CHANGE_COLOR.same }));
  }, [file, period, openRoute, view, modeRoutes]);
  useEffect(() => { if (view === 'fleet' && route) setRoute(null); }, [view, route, setRoute]);
  // The map's pick in a ref: a new callback each render would redraw the overlay every time.
  const setRouteRef = useRef(setRoute);
  setRouteRef.current = setRoute;
  const routeRef = useRef(openRoute);
  routeRef.current = openRoute;
  const viewRef = useRef(view);
  viewRef.current = view;
  // #1748: an empty-map click or Escape (a null pick) closes the open route, as on the main map.
  const onPick = useMemo(() => (p: MapPick | null) => {
    if (p?.kind === 'line' && p.route && viewRef.current === 'schedules') setRouteRef.current(p.route);
    else if (!p && routeRef.current) setRouteRef.current(null);
  }, []);
  const { setOverlay } = usePageMapOverlay();
  // Studio's frame owns where the map is framed (CIV-1925).
  const { frameKey, framedMemory, holdFrame } = useStudioMapFrame();
  useEffect(() => {
    setOverlay({ layer: { kind: 'lines', lines }, lineColours: null, selected: null, onPick, highlightRoute: openRoute, frameKey, framedMemory, holdFrame, frameCard: cardRef });
  }, [setOverlay, lines, onPick, openRoute, frameKey, framedMemory, holdFrame]);
  useEffect(() => () => setOverlay(null), [setOverlay]);

  const change = openRoute ? file.changes.find(c => c.route === openRoute) ?? null : null;
  const intro = file.day ? C.intro(agency, dayInSentence(file.day), shortDate(file.before.date) ?? file.before.date, shortDate(file.after.date) ?? file.after.date) : C.noDay;
  // CIV-2058: when no earlier schedule from the same season exists, the page names the two seasons compared.
  const seasons = [studioSeason(file.before.date), studioSeason(file.after.date)] as const;
  const seasonNote = seasons[0] && seasons[1] && seasons[0] !== seasons[1] ? C.seasons(seasons[0], seasons[1]) : '';
  const leftOut = (['after', 'before'] as const).map(side => {
    const days = file.leftOut.filter(l => l.sides.includes(side)).map(l => capitalizeFirst(dayPlural(l.day)));
    return days.length ? C.leftOut(joinList(days), side === 'after') : null;
  }).filter((n): n is string => !!n);
  const routeLabel = openRoute ? routeTitle({ route: openRoute, name: change?.name ?? null }) : null;
  // Whether the comparison found the open route unchanged on every compared day: drawn lines alone do not prove it,
  // since a route changed only on a day this page does not show, or renamed since, still has lines on either side.
  const routeInSchedules = openRoute ? file.unchanged.includes(openRoute) : false;

  return (
    <>
      {searchOpen ? (
        <StudioRouteSearch agencySlug={slug} agencyName={agency} routes={searchRoutes} onPick={onSearchPick} frameStyle={frameStyle} />
      ) : openRoute && routeLabel ? (
        // CIV-1827: one card for the open route, as the main map's route card: the way back, the route's name, what
        // changed between the two dates, then what running it at other frequencies takes.
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={routeLabel.text}>
          <PanelBody className="px-4 pt-4 pb-2">
            <SidebarCardShell>
              <SidebarCardHeaderBlock>
                <SidebarCardHeader back={{ to: agency, onClick: () => setRoute(null) }} title={<RouteTitleName label={routeLabel} />} />
              </SidebarCardHeaderBlock>
              <ScheduleRouteSection change={change} routeInSchedules={routeInSchedules} beforeDate={file.before.date} afterDate={file.after.date} period={period} />
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      ) : view === 'fleet' && vehicles == null ? (
        // CIV-2003: while the vehicles file loads, the map's own loading pill (CIV-4705), in the mode word the no-service line uses.
        <ViewLoadingPill what={vehiclesWord(agencyModes)} />
      ) : view === 'fleet' ? (
        // CIV-1922: Fleet opens on the fleet itself, the vehicles the whole agency needs at the time of day, under the
        // shared agency card's top as on Live and the main map; Fleet's own figures start below it.
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agency} data-report-anchor="true">
          {agencyEntry && <AgencyPageHeader agency={agencyEntry} day={now?.day ?? 'Weekday'} period={period} onModeRoutes={setModeRoutes} />}
          {/* CIV-2003: PanelBody is the shared scroll area; an empty panel says so in the shared line, a lead line is card body text. */}
          <PanelBody className={vehicles === 'missing' ? undefined : 'px-4 pt-3 pb-3'}>
            {vehicles === 'missing' ? <PanelEmpty>{C.noData}</PanelEmpty>
              : vehicles ? (splitModes.length
                ? <FleetModePanel vehicles={vehicles} period={period} setPeriod={setPeriod} modes={splitModes} runningNow={runningNow} scheduled={scheduledModesShown} scheduledHour={hourlyNow?.byModeHour ?? null} day={fleetChartDay(vehicles, today)} />
                : <FleetNowPanel vehicles={vehicles} period={period} setPeriod={setPeriod} modes={agencyModes} runningNow={runningNow} scheduled={scheduledShown} scheduledHour={hourlyNow?.hour ?? null} day={fleetChartDay(vehicles, today)} rowCountsByHour={isNow ? rowCountsByHour(networkByHour, agencyModes) : undefined} />)
              : null}
          </PanelBody>
        </StudioPanel>
      ) : (
        // CIV-2182 (Ryan, 2026-11-25: "Maybe scehedules should be a full page too idk"; 2026-11-26: "Feel like the Schedules page
        // isn't ideal as a panel like it currently is and I think we were considering making that a full-page tool"): the list is a
        // full page under Studio's top bar, as the review mock-up showed; a route picked from it opens its card on the map.
        <section aria-label={PAGE_NAMES.studioSchedules} className={MAP_APP_PAGE}>
          <div className={MAP_APP_PAGE_COLUMN}>
            <PageTitle>{PAGE_NAMES.studioSchedules}</PageTitle>
            {/* As wide as the card is elsewhere, its text level with the page's. */}
            {agencyEntry && <div data-report-anchor="true" className="mt-1 -mx-4 max-w-xs"><AgencyPageHeader agency={agencyEntry} day={now?.day ?? 'Weekday'} period={period} onModeRoutes={setModeRoutes} /></div>}
            <div className="mt-3">
              <CardBodyText>{intro}</CardBodyText>
              {seasonNote && <CardBodyText>{seasonNote}</CardBodyText>}
              {leftOut.map(n => <CardBodyText key={n}>{n}</CardBodyText>)}
            </div>
            <div className="mt-4 flex flex-col">
              <SummaryChanges file={file} onPick={setRoute} only={modeRoutes} />
            </div>
          </div>
        </section>
      )}
      {/* The map's key, only while the map shows (a route's card); the full page has no map. */}
      {openRoute && <FleetMapKey beforeDate={file.before.date} afterDate={file.after.date} />}
    </>
  );
}
