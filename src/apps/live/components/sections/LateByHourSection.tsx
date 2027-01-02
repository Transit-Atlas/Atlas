import { useState, type ReactNode } from 'react';
import { MISSING_VALUE } from '../../../../../shared/missingValue';
import { periodKeyForHour, SPARKLINE_HOURS } from '../../../../../shared/config';
import { adherenceForDay, healthyCounts, healthyDatesOf, healthyLateByHour, ofKind, type DashboardBand, type DashboardBandData, type LiveV3 } from '../../../../../shared/liveDashboard';
import { LATE_BY_HOUR_TITLE, LATE_LABEL, lateThreshold, excludingText, fadedNoteText, lateCount, lateHourLine } from '../../../../../shared/liveWording';
import { KPI_TILE } from '../kpiTileStyle';
import { LIVE_DAY_HOURS, liveChartHours, type HourHover } from '../../../../../shared/sparklinePeriods';
import { lateForDays, type DayKind } from '../../../../utils/liveKpi';
import ErrorBoundary from '../../../../components/ErrorBoundary';
import HourSpark, { type HourValue } from '../../../../components/charts/HourSpark';
import { CountSparkline } from '../../../../components/Interval/HeadwaySparkline';
import { hourTime } from '../../../../../shared/timeText';
import LegendItem from '../../../../components/ui/LegendItem';
import Widget from '../tool/Widget';
import { LATE_SHARE_SWATCH, lateShareColor } from '../lateShare';
import Section from './Section';
import LeftOutDays from '../LeftOutDays';
import SectionNotes from '../SectionNotes';
import { DAYS } from './figures';
import { dayPlural } from '../../../../../shared/rules/days';
import { LIVE_FEW_MEASUREMENTS, LIVE_NO_DEPARTURES_IN_PERIOD, LIVE_TOO_FEW_DEPARTURES, LIVE_TOO_FEW_SCHEDULED_DEPARTURES, liveNoGoodDays, BY_HOUR_HEADING, LATE_PERCENT_LEGEND, DEPARTURES_COLUMN } from '../../../../../shared/noticeCopy';
import { percentText, countText } from '../../../../../shared/numberText';
import { SubsectionTitle } from '../../../../components/ui/PageTitle';
import Card from '../../../../components/ui/Card';
import HintLabel from '../../../../components/ui/HintLabel';
import { LIVE_MIN_CHART_HOUR_SHARE, LIVE_MIN_GOOD_DAYS, LIVE_MIN_SAMPLE } from '../../../../../shared/rules/live';

/** Fewer departures than this and an hour's bar is faded. */
const MIN_N = LIVE_MIN_SAMPLE;
/** A figure resting on fewer good days than this reads as thin: dimmed, with the tile's hover text. */
export const MIN_GOOD_DAYS = LIVE_MIN_GOOD_DAYS;
export const THIN_HINT = LIVE_FEW_MEASUREMENTS;
/** The top of a row's shared scale: the highest bar among hours with enough departures, at least 10%, rounded up to a tenth. */
export const rowMax = (hours: readonly HourValue[]): number => Math.ceil(Math.max(0.1, ...hours.filter(h => h.n >= MIN_N).map(h => h.value)) * 10) / 10;

/** The days of the week the figures are for (the days counted are some of these). */
const windowDatesOf = (v3: LiveV3): string[] => v3.weekly?.thisWeek.dates ?? v3.window.dates;

/** The days of this kind (all days, or one of the map's) the figures leave out, as dates. */
export const leftOutDays = (v3: LiveV3, kind: DayKind): string[] => windowDatesOf(v3).filter(d => ofKind(d, kind) && !healthyDatesOf(v3).includes(d));
/** "Excluding Oct 11" (the reason, naming the days, is the hover), or null when every day of this kind counts. */
export const leftOutOf = (v3: LiveV3, kind: DayKind): string | null => excludingText(leftOutDays(v3, kind));
/** Those of them left out because they didn't match the timetable (CIV-6543). */
const notMatchedOf = (v3: LiveV3): string[] | undefined => v3.weekly?.notMatched;
/** The route's whole week (the planner's chart). */
export const routeLeftOut = (v3: LiveV3): string[] => leftOutDays(v3, 'all');
export const isThin = (days: number | undefined | null) => days != null && days > 0 && days < MIN_GOOD_DAYS;

/**
 * The late-by-hour figures for one kind of day, narrowed to a direction when `dir` is set: the one place they are read,
 * so every surface draws the same numbers. They count only this week's days with good recordings, the same days as the
 * tiles. A direction's figures and a file without per-day figures keep the all-days counts (the analysis stores those
 * only as totals).
 */
export function lateByHourModel(v3: LiveV3, data: DashboardBandData, dir: number | null) {
  const healthy = healthyDatesOf(v3);
  const blockOf = (d: DayKind) => adherenceForDay(data.adherence.timepoints, d);
  const countsFor = (d: DayKind): { n: number; lateShare: number; earlyShare: number; days?: number } | null => {
    const b = blockOf(d);
    if (dir != null) return b.byDirection[String(dir)] ?? null;
    // A file with no per-date counts keeps the totals.
    return b.byDate.length ? healthyCounts(b.byDate, healthy, d) : b.overall;
  };
  const sparkHours = (d: DayKind, band: DashboardBand): HourValue[] => (healthyLateByHour(v3, d) ?? blockOf(d).byHour).filter(h => h.n > 0 && (band === 'all' || periodKeyForHour(h.hour) === band)).map(h => ({ hour: h.hour, value: h.lateShare, n: h.n }));
  return { blockOf, countsFor, sparkHours };
}

/** The tool panel's hours: the whole route, good days, every hour with departures. */
export const routeLateHours = (v3: LiveV3): HourValue[] => lateByHourModel(v3, v3.bands.all, null).sparkHours('all', 'all');

/** The route's overall late share, good days, all times of day. */
/** Good days behind the route's late figures. */
export const routeLateDays = (v3: LiveV3): number => healthyCounts(v3.bands.all.adherence.timepoints.all.byDate, healthyDatesOf(v3), 'all')?.days ?? 0;


export const routeLateOverall = (v3: LiveV3): number | null => healthyCounts(v3.bands.all.adherence.timepoints.all.byDate, healthyDatesOf(v3), 'all')?.lateShare ?? null;

type MiniProps = { chart: 'mini'; hours: readonly HourValue[]; band: DashboardBand; overall: number | null; /** Good days behind the figure; fewer than 3 dims it. */ days?: number; /** Bar area height in px. */ height?: number; /** What the figures cover, before the days counted ("both directions"). */ scope?: string; /** The time of day, at the right end of the title's line (Studio's route panel, CIV-3159); the chart then names only a hovered one. */ period?: string; /** The days left out, if any. */ leftOut?: string[] ; notMatched?: readonly string[]};
type Props = {
  /**
   * `spark` is the dashboard's line chart per kind of day (`allOnly` keeps All days);
   * `bars` is the stacked Ahead / On time / Late bars: for the three kinds of day when `day` is not set (Full
   * analysis), for that one day with a tile (Explore, which filters hours by `band` and may put `before` above);
   * `mini` is the tool panel's one-line chart with the time of day shaded.
   */
  chart: 'spark' | 'bars';
  v3: LiveV3; data: DashboardBandData; band: DashboardBand; dir: number | null;
  title?: string; id?: string; shrink?: boolean; boundary?: string; before?: ReactNode;
  day?: DayKind; allOnly?: boolean;
};

interface DayChart { kind: DayKind; label: string; late: { share: number; n: number; days: number } | null; hours: HourValue[]; /** Rests on fewer than 3 good days. */ thin?: boolean; /** The days of this kind left out, if any. */ leftOut?: string[]; notMatched?: string[] }

/**
 * The one late-by-hour chart: late-share bars coloured by the strip's three steps on a % axis, the departures in a thin
 * band under them, and the times of day named under the hours. A row of charts shares one scale, one axis and one hover,
 * so hovering an hour or a time of day marks the same one in each.
 */
function ChartRow({ cols, tall = false, withLabels = true, showNote }: { cols: DayChart[]; tall?: boolean; withLabels?: boolean; showNote: boolean }) {
  const [hover, setHover] = useState<HourHover | null>(null);
  // One scale for the row, set by the bars with enough departures: a thin hour that runs higher is capped at the top of its chart (marked), so it cannot flatten the others.
  const max = rowMax(cols.flatMap(c => c.hours));
  const scale = { min: 0, max };
  const axis = liveChartHours(h => cols.some(cc => (cc.hours.find(x => x.hour === h)?.n ?? 0) >= MIN_N));
  return (
    <>
      <div className={`mt-4 grid gap-x-8 gap-y-6 ${cols.length > 1 ? 'md:grid-cols-2 xl:grid-cols-4' : ''}`}>
        {cols.map(c => {
          return (
            <div key={c.kind} className={`min-w-0 ${c.thin ? 'opacity-60' : ''}`} title={c.thin ? THIN_HINT : undefined}>
              {!withLabels && cols.length > 1 && <div className="text-sm font-bold">{c.label}</div>}
              {withLabels && (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <SubsectionTitle>{c.label}</SubsectionTitle>
                    <LeftOutDays className="text-sm text-[var(--text-dim)]" dates={c.leftOut ?? []} notMatched={c.notMatched} />
                  </div>
                  {c.late && c.late.n > 0 && <div className="mt-1 text-2xl font-black tracking-tight"><HintLabel hint={`${countText(c.late.n)} departures`}>{percentText(c.late.share)} <span className="text-sm font-bold text-[var(--text-muted)]">late</span></HintLabel></div>}
                </>
              )}
              {c.late && c.late.n > 0 ? (
                <div className="mt-2">
                  {c.hours.length ? (
                    <HourSpark departures yAxis periodBand idleText={c.thin ? THIN_HINT : undefined} barColor={lateShareColor} hover={hover} onHover={setHover} height={tall ? 120 : undefined} hoverLine={(t, v) => lateHourLine(t, lateCount(v.value, v.n), v.n)} values={c.hours} hours={axis} scale={scale} color="var(--status-negative-text)" format={percentText} unit="departures" valueHeader={LATE_LABEL}
                      ariaLabel={`${c.label}: share of departures late by hour of the day, ${percentText(c.late.share)} late overall.`} />
                  ) : <p className="text-sm text-[var(--text-muted)]">{LIVE_NO_DEPARTURES_IN_PERIOD}</p>}
                </div>
              ) : withLabels ? <p className="mt-1 text-sm text-[var(--text-muted)]">{liveNoGoodDays(c.kind === 'all' ? 'days' : dayPlural(c.kind))}</p> : null}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
        <LegendItem color={LATE_SHARE_SWATCH}>{LATE_PERCENT_LEGEND}</LegendItem>
        <LegendItem color="var(--text-dim)" swatchClassName="opacity-50">{DEPARTURES_COLUMN}</LegendItem>
      </div>
      {showNote && <p className="mt-2 text-xs text-[var(--text-dim)]">{fadedNoteText(MIN_N, 'departures')} The percentages count only days with good recordings, as the tiles do.</p>}
    </>
  );
}

function Spark({ v3, data, band, dir, allOnly = false, title }: Props & { title: string }) {
  const m = lateByHourModel(v3, data, dir);
  const healthy = healthyDatesOf(v3);
  const cols: DayChart[] = DAYS.filter(([kind]) => !allOnly || kind === 'all').map(([kind, label]) => {
    const late = lateForDays(m.blockOf(kind).byDate, healthy, kind);
    return { kind, label, late, hours: m.sparkHours(kind, band), thin: isThin(late?.days), leftOut: leftOutDays(v3, kind), notMatched: notMatchedOf(v3) };
  });
  return (
    <Section id="dash-days" title={title} intro={<>How often trips leave the end of the line {lateThreshold(v3.thresholds)}, by kind of day and the hour they start.{dir != null && ' This shows both directions together.'}</>}>
      <ChartRow cols={cols} tall={allOnly} showNote={!allOnly} />
    </Section>
  );
}

function Tile({ label, value, sub, thin = false }: { label: string; value: string; sub: string; thin?: boolean }) {
  return (
    // The week tiles' look (KpiTile), from the one tile style (CIV-1117 row 3).
    <Card tone="surface" className={`${KPI_TILE.frame} ${thin ? 'opacity-60' : ''}`} title={thin ? THIN_HINT : undefined}>
      <div className={KPI_TILE.label}>{label}</div>
      <div className={KPI_TILE.value}>{value}</div>
      <div className={KPI_TILE.line}>{sub}</div>
      {thin && <div className={KPI_TILE.line}>{THIN_HINT}</div>}
    </Card>
  );
}

/** Full analysis: a tile for each kind of day, then the shared chart row. */
function BarsAll({ v3, data, dir }: { v3: LiveV3; data: DashboardBandData; dir: number | null }) {
  const m = lateByHourModel(v3, data, dir);
  const all = m.countsFor('all');
  if (!(all && all.n > 0)) return <p className="mt-3 text-sm text-[var(--text-muted)]">{LIVE_TOO_FEW_SCHEDULED_DEPARTURES}</p>;
  const cols: DayChart[] = DAYS.map(([kind, label]) => {
    const c = m.countsFor(kind);
    return { kind, label, late: c && c.n > 0 ? { share: c.lateShare, n: c.n, days: c.days ?? 0 } : null, hours: m.sparkHours(kind, 'all'), thin: isThin(c?.days) };
  });
  return (
    <>
      <p className="mt-2 text-sm text-[var(--text-muted)]">Share of trips that left the end of the line {lateThreshold(v3.thresholds)}.</p>
      <div className="mt-3 grid max-w-3xl grid-cols-2 gap-2 sm:grid-cols-4">
        {DAYS.map(([k, label]) => {
          const c = m.countsFor(k);
          return c && c.n > 0
            ? <Tile key={k} label={label} value={percentText(c.lateShare)} sub={`late, of ${countText(c.n)} · ${percentText(c.earlyShare)} ahead`} thin={isThin(c.days)} />
            : <Tile key={k} label={label} value={MISSING_VALUE} sub={LIVE_TOO_FEW_DEPARTURES} />;
        })}
      </div>
      <SubsectionTitle className="mt-6">{BY_HOUR_HEADING}</SubsectionTitle>
      <ChartRow cols={cols} withLabels={false} showNote />
    </>
  );
}

/** Explore: the chosen kind of day, the time of day filter applied, with a tile that also names the lateness threshold. */
function BarsOne({ v3, data, band, dir, day }: { v3: LiveV3; data: DashboardBandData; band: DashboardBand; dir: number | null; day: DayKind }) {
  const m = lateByHourModel(v3, data, dir);
  const c = m.countsFor(day);
  const label = DAYS.find(([k]) => k === day)![1];
  if (!c || c.n === 0) return <p className="mt-3 text-sm text-[var(--text-muted)]">{LIVE_TOO_FEW_SCHEDULED_DEPARTURES}</p>;
  const col: DayChart = { kind: day, label, late: { share: c.lateShare, n: c.n, days: c.days ?? 0 }, hours: m.sparkHours(day, band), thin: isThin(c.days) };
  return (
    <div className="mt-4 grid items-start gap-6 md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className={`${KPI_TILE.frame} ${isThin(c.days) ? 'opacity-60' : ''}`} title={isThin(c.days) ? THIN_HINT : undefined}>
        <div className={KPI_TILE.label}>{label}</div>
        <div className={KPI_TILE.value}>{percentText(c.lateShare)}</div>
        <div className={KPI_TILE.line}>late, of {countText(c.n)} · {percentText(c.earlyShare)} ahead</div>
        <div className={KPI_TILE.line}>{lateThreshold(v3.thresholds)}</div>
        {isThin(c.days) && <div className={KPI_TILE.line}>{THIN_HINT}</div>}
      </div>
      <div className="min-w-0"><ChartRow cols={[col]} withLabels={false} showNote /></div>
    </div>
  );
}

/** A Live hour (0-23) on the chart's 5am-4am axis. */
const chartHour = (hour: number): number => LIVE_DAY_HOURS.find(h => h % 24 === hour) ?? hour;

/** Hours with enough departures the chart needs before it draws (LIVE_MIN_CHART_HOUR_SHARE of the chart's hours). */
export const MIN_CHART_HOURS = Math.ceil(SPARKLINE_HOURS.length * LIVE_MIN_CHART_HOUR_SHARE);

/**
 * The tool panel chart's bars, on the route card chart's 5am-4am axis, in percent. An hour with too few departures to
 * state draws no bar, as the map's chart draws none for an hour without service. Null when too few hours are measured.
 */
export function miniChartBars(hours: readonly HourValue[]): Record<number, number> | null {
  const measured = hours.filter(h => h.n >= MIN_N);
  if (measured.length < MIN_CHART_HOURS) return null;
  return Object.fromEntries(measured.map(h => [chartHour(h.hour), Math.round(h.value * 1000) / 10]));
}

/** The tool panel's card: late share by hour over the whole 5am-4am day, the chosen time of day shaded. */
function Mini({ hours, band, days, leftOut, notMatched, scope, period }: Omit<MiniProps, 'chart'>) {
  // Ryan, 2026-11-27 ("If there's few measurements then should we hide the chart", "1"): with too few measurements, on too
  // few days or in too few hours, the whole section is hidden.
  const bars = miniChartBars(hours);
  if (!bars || isThin(days)) return null;
  return (
    <Widget title={LATE_BY_HOUR_TITLE} size="medium" end={period}
      // The days left out (and, outside Studio, the scope) under the title, as on the week table (SectionNotes).
      action={<SectionNotes scope={scope} excluding={leftOut?.length ? <LeftOutDays dates={leftOut} notMatched={notMatched} /> : null} />}>
      {/* Ryan, 2026-11-27 ("redesign the sparkline here to be more like the one on the main map"): the route card's own
          chart (CountSparkline is HeadwaySparkline), fed the late share by hour and coloured by the lateness steps. */}
      <CountSparkline
        countByHour={bars}
        color={pct => lateShareColor(pct / 100)}
        label={LATE_LABEL}
        title={LATE_BY_HOUR_TITLE}
        period={band === 'all' ? undefined : band}
        periodOnHoverOnly={!!period}
        hourTitle={h => { const x = hours.find(v => v.hour === h % 24); return x ? lateHourLine(hourTime(h % 24), lateCount(x.value, x.n), x.n) : undefined; }}
      />
    </Widget>
  );
}

/**
 * Late by hour: how often departures are late, hour by hour. One component for every surface; `chart` picks how it
 * is drawn (see Props). The title is the caller's (the surfaces word it differently).
 */
export default function LateByHourSection(props: Props | MiniProps): ReactNode {
  if (props.chart === 'mini') return <Mini hours={props.hours} band={props.band} overall={props.overall} days={props.days} leftOut={props.leftOut} notMatched={props.notMatched} height={props.height} scope={props.scope} period={props.period} />;
  const { chart, v3, data, band, dir, title = LATE_BY_HOUR_TITLE, id, shrink, boundary, before, day } = props;
  if (chart === 'spark') return <Spark {...props} title={title} />;
  const body = day ? <BarsOne v3={v3} data={data} band={band} dir={dir} day={day} /> : <BarsAll v3={v3} data={data} dir={dir} />;
  return (
    <Section id={id ?? 'b1'} title={title} shrink={shrink}>
      {before}
      {boundary ? <ErrorBoundary label={boundary}>{body}</ErrorBoundary> : body}
    </Section>
  );
}
