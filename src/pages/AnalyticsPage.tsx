import { useEffect, useId } from 'react';
import {
  ANALYTICS_API_URL, ANALYTICS_COPY as C, analyticsAsOfLine as asOfLine, analyticsIntro, ANALYTICS_MAIN_DAYS, actionName, GA_REGION_ALIASES, PAGE_VIEWS_FIXED_ON, pageViewsOverCounted, TILE_MAP_COUNTRIES, placeName, renamedRows, shortLabel, sourceName,
  type AnalyticsResponse, type AnalyticsRow, type AnalyticsToday, type AnalyticsTotals, type AnalyticsWindow,
} from '../../shared/analyticsReport';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import PageSection, { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import FigureTile, { changeLine, FigureGrid } from '../components/ui/FigureTile';
import { type DataTableColumn } from '../components/ui/DataTable';
import LineChart from '../components/charts/LineChart';
import RankedBars from '../components/charts/RankedBars';
import TileMap, { type MapTile } from '../components/charts/TileMap';
import ChartTableDetails from '../components/charts/ChartTableDetails';
import { CHART_PANEL_PADDED as PANEL } from './pageStyles';
import { useFetchJson } from '../hooks/useFetchJson';
import { REGION_TILES } from '../../shared/regionTileGrid';
import { tabTitle } from '../../shared/pageNames';
import { countText, percentText } from '../../shared/numberText';
import { minutesText } from '../../shared/liveFormat';
import { dateRange, isoDate, shortDate } from '../../shared/dateText';
import { MISSING_VALUE } from '../../shared/missingValue';
import { HOME_PATH } from '../../shared/rules/paths';
import { ANALYTICS_FILTER_MIN_CHANGES, filterRows, type AnalyticsFilterChoice } from '../../shared/analyticsFilters';
import PageLoadState from '../components/ui/PageLoadState';

/**
 * CIV-2068: the internal Analytics page (dev server only, listed on /internal). Google Analytics figures read through the
 * local API (local-api/analytics.ts), which holds the read-only key; the browser only sees the figures.
 * Ryan, 2026-11-22: "Could the http://localhost:5182/internal/analytics page be any better? Like a chart or something or a
 * more interesting way of showing the data based on our existing designs elsewhere", picked 1 (all four): key figures with
 * the change from the period before (Free Child Fares' figure cards), visitors per day (the chart collection's LineChart),
 * top pages and sources as the Frequent Service story's ranked bars, and a note while a period still holds the page views
 * GA over-counted before PAGE_VIEWS_FIXED_ON. Then: "I don't like how Last 7 and Last 28 are basically two separate pages
 * on top of each other" and "Maybe last 14 and 28?", then "instead of a 7/14/28 day switcher ... what if we just showed all
 * that data without needing a switcher like intuitively" (every chart shows 28 days), and "Should countries
 * be a basic lil map" (Free Child Fares' state and province tile map, with countries outside it listed beside). Then, asked
 * what's missing, "Yes to all": time per visit and returning visitors as key figures, what visitors did (Atlas's own
 * events), and top cities under the map. The key figures no longer repeat the period on every tile or add the shorter
 * period's count beside the figure: the period is said once under Overview, and each tile keeps its figure and one line
 * (the 7-day figures were never read, so there is no 7/14/28 choice to offer from what is already read).
 */

const SECTIONS = [
  { id: 'analytics-overview', label: C.figuresHeading, nav: C.nav.overview },
  { id: 'analytics-daily', label: C.daily, nav: C.nav.daily },
  { id: 'analytics-actions', label: C.actions, nav: C.nav.actions },
  { id: 'analytics-sources', label: C.sources, nav: C.nav.sources },
  { id: 'analytics-pages', label: C.pages, nav: C.nav.pages },
  { id: 'analytics-where', label: C.where, nav: C.nav.where },
] as const;
const [OVERVIEW, DAILY, ACTIONS, SOURCES, PAGES, WHERE] = SECTIONS;
/** Room for a page address such as "/agencies/metrostlouis" beside its bar. */
const BAR_LABEL_WIDTH = '11rem';
const BAR_FILL = 'var(--text-muted)';
/** Tile shading: Free Child Fares' fill (text-muted mixed into the panel), from faint for one visitor to strong for the most. */
const tileFill = (mix: number) => `color-mix(in srgb, var(--text-muted) ${mix}%, transparent)`;
const TILE_MIX_MIN = 15, TILE_MIX_MAX = 90, TILE_DARK_FROM = 85;

function rowColumns(nameHeader: string, valueHeader: string): DataTableColumn<AnalyticsRow>[] {
  return [
    { key: 'name', header: nameHeader, rowHeader: true, cell: r => r.name },
    { key: 'value', header: <span className="block text-right">{valueHeader}</span>, className: 'text-right', cell: r => countText(r.value) },
  ];
}

/** CIV-5807: true while the window or the one it's compared with starts before GA stopped counting map moves as page views. */
function overCounted(w: AnalyticsWindow): boolean {
  const lastDay = isoDate(w.daily[w.daily.length - 1]?.date) ?? new Date().toISOString().slice(0, 10);
  return pageViewsOverCounted(w.days, lastDay);
}

const secondsText = (seconds: number) => minutesText(seconds / 60);

/** The visit-length figure and its unit apart ("2.2", "min"), so the unit sits smaller beside the figure on one line. */
function secondsParts(seconds: number): { value: string; unit?: string } {
  const text = secondsText(seconds);
  const at = text.lastIndexOf(' ');
  return at > 0 ? { value: text.slice(0, at), unit: text.slice(at + 1) } : { value: text };
}

/** CIV-5781: the most common source (sources added up under one name, as in the Sources bars) and its share of visits. */
function topSource(w: AnalyticsWindow): { name: string; share: string } | null {
  const top = renamedRows(w.sources, sourceName)[0];
  return top ? { name: top.name, share: percentText(w.totals.visits > 0 ? top.value / w.totals.visits : 0) } : null;
}
const engagedShare = (w: AnalyticsWindow) => percentText(w.totals.visits > 0 ? w.engaged.now / w.totals.visits : 0);

function Figures({ w, today }: { w: AnalyticsWindow; today?: AnalyticsToday }) {
  const counts: Array<keyof Omit<AnalyticsTotals, 'visitSeconds'>> = ['visitors', 'visits', 'pageViews'];
  const source = topSource(w);
  const visitTime = secondsParts(w.totals.visitSeconds);
  // The period is said once, under the heading; each tile keeps its figure and one line (its change, or its share).
  return (
    <>
      <FigureGrid tiles={[
        ...counts.map(k => (
          <FigureTile key={k} name={C.totals[k]} value={countText(w.totals[k])} note={changeLine(w.totals[k], w.previous[k])} />
        )),
        <FigureTile key="engaged" name={C.engaged} hint={C.engagedDefinition} value={engagedShare(w)}
          note={C.engagedCount(countText(w.engaged.now), countText(w.totals.visits))} />,
        <FigureTile key="returning" name={C.totals.returning} value={countText(w.returning)}
          note={C.returningShare(percentText(w.totals.visitors > 0 ? w.returning / w.totals.visitors : 0))} />,
        <FigureTile key="topSource" name={C.topSource} value={source?.name ?? MISSING_VALUE}
          note={source ? C.sourceShare(source.share) : MISSING_VALUE} />,
        <FigureTile key="visitTime" name={C.totals.visitSeconds} value={visitTime.value} unit={visitTime.unit}
          note={changeLine(w.totals.visitSeconds, w.previous.visitSeconds)} />,
        // CIV-6372: the eighth slot, today so far; the tiles before it stay on finished days. Absent from an older read.
        ...(today ? [<FigureTile key="today" name={C.today} value={countText(today.visitors)} note={C.todayNote} />] : []),
      ]} />
      <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{C.ownVisits}</p>
    </>
  );
}

function Bars({ heading, rows, nameHeader, valueHeader, nameOf = n => n }: { heading: string; rows: AnalyticsRow[]; nameHeader: string; valueHeader: string; nameOf?: (name: string) => string }) {
  const tableId = useId();
  if (!rows.length) return null;
  const named = renamedRows(rows, nameOf);
  return (
    <>
      <RankedBars
        label={C.barsLabel(heading)}
        labelWidth={BAR_LABEL_WIDTH}
        bars={named.map(r => ({ key: r.name, label: shortLabel(r.name), value: r.value, fill: BAR_FILL, sentence: `${r.name}: ${countText(r.value)}` }))}
        max={Math.max(...named.map(r => r.value))}
        details={tableId}
      />
      <ChartTableDetails id={tableId} caption={heading} columns={rowColumns(nameHeader, valueHeader)} rows={named} rowKey={r => r.name} />
    </>
  );
}

/** A filter's choices with their share of its changes; each stays whole when the line wraps (a choice can hold commas: "Bus, Ferry"). */
function Choices({ of, choices }: { of: number; choices: readonly AnalyticsFilterChoice[] }) {
  return (
    <span className="flex flex-wrap justify-end gap-x-4 text-[var(--text-muted)]">
      {choices.map(c => <span key={c.name} title={countText(c.value)}>{c.name} <span className="text-[var(--text-primary)]">{percentText(c.value / of)}</span></span>)}
    </span>
  );
}

/**
 * CIV-5784: which filters visitors changed and to what, under the actions chart. CIV-6119 (Ryan, of the stacked bars: "This is
 * very messy too"): one plain bar per filter, most changed first, its top choices in words under it and the rest on opening.
 */
function Filters({ w }: { w: AnalyticsWindow }) {
  const { shown, few } = filterRows(w.filters);
  if (!shown.length && !few.length) return null;
  return (
    <div className={`mt-4 ${PANEL}`}>
      <h3 className="mb-2 text-xs font-bold text-[var(--text-primary)]">{C.filters}</h3>
      {shown.length > 0 && (
        <RankedBars label={C.filters} labelWidth={BAR_LABEL_WIDTH} max={shown[0].count}
          bars={shown.map(f => ({
            key: f.name, label: f.name, value: f.count, fill: 'var(--color-brand)', sentence: `${f.name}: ${countText(f.count)}`,
            under: (
              <>
                <Choices of={f.count} choices={f.top} />
                {f.rest.length > 0 && (
                  <details>
                    <summary className="ml-auto w-fit text-[var(--text-muted)]">{C.moreChoices(f.rest.length)}</summary>
                    <Choices of={f.count} choices={f.rest} />
                  </details>
                )}
              </>
            ),
          }))} />
      )}
      {few.length > 0 && <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{C.fewChanges(ANALYTICS_FILTER_MIN_CHANGES, few)}</p>}
    </div>
  );
}

function Where({ w }: { w: AnalyticsWindow }) {
  const tableId = useId();
  const visitors = new Map<string, number>();
  for (const r of w.regions) {
    const name = GA_REGION_ALIASES[r.name] ?? r.name;
    if (REGION_TILES[name]) visitors.set(name, (visitors.get(name) ?? 0) + r.value);
  }
  const most = Math.max(1, ...visitors.values());
  const tiles: MapTile[] = Object.entries(REGION_TILES).map(([region, { abbr, col, row }]) => {
    const n = visitors.get(region) ?? 0;
    const mix = n > 0 ? Math.round(TILE_MIX_MIN + (TILE_MIX_MAX - TILE_MIX_MIN) * (n / most)) : 0;
    return { key: region, abbr, col, row, value: n > 0 ? countText(n) : MISSING_VALUE, fill: n > 0 ? tileFill(mix) : 'none', darkFill: mix >= TILE_DARK_FROM, sentence: C.regionSentence(region, countText(n)) };
  });
  const rows = [...visitors].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const elsewhere = w.countries.filter(c => !TILE_MAP_COUNTRIES.includes(c.name));
  return (
    <>
      <div className={PANEL}>
        <TileMap tiles={tiles} label={C.mapLabel(w.days)} details={tableId} />
        <ChartTableDetails id={tableId} caption={C.where} columns={rowColumns(C.region, C.visitorsColumn)} rows={rows} rowKey={r => r.name} />
      </div>
      {w.cities.length > 0 && (
        <div className={`mt-4 ${PANEL}`}>
          <h3 className="mb-4 text-xs font-bold text-[var(--text-primary)]">{C.cities}</h3>
          <Bars heading={C.cities} rows={w.cities} nameHeader={C.city} valueHeader={C.visitorsColumn} />
        </div>
      )}
      {elsewhere.length > 0 && (
        <div className={`mt-4 ${PANEL}`}>
          <h3 className="mb-4 text-xs font-bold text-[var(--text-primary)]">{C.otherCountries}</h3>
          <Bars heading={C.otherCountries} rows={elsewhere} nameHeader={C.country} valueHeader={C.visitorsColumn} nameOf={placeName} />
        </div>
      )}
    </>
  );
}

/**
 * Visitors per day. CIV-5783 (Ryan, 2026-12-14: "a combo bar/line chart w bar being visitors and line being returning
 * visitors or stacked bar chart idk if we should test out both"): both, side by side on the same days, until he picks.
 * Before the local API gives new and returning visitors per day, the plain line chart stays.
 */
function DailyCharts({ w }: { w: AnalyticsWindow }) {
  const points = w.daily.map((d, i) => {
    const iso = isoDate(d.date) ?? d.date;
    return { x: i, y: d.visitors, label: dateRange(iso, iso), sentence: C.daySentence(countText(d.visitors), d.returning == null ? null : countText(d.returning)) };
  });
  const stacked = points.map((p, i) => ({ ...p, sentence: C.dayStackSentence(countText(Math.max(0, p.y - (w.daily[i].returning ?? 0))), countText(w.daily[i].returning ?? 0)) }));
  const common = { yTitle: C.dailyAxis, yMin: 0, formatY: countText, height: 200, points, xTickLabels: (_p: unknown, i: number) => i % 7 === 0 };
  if (!w.daily.every(d => d.returning != null)) return <div className={`mt-4 ${PANEL}`}><LineChart label={C.dailyLabel(w.days)} {...common} /></div>;
  const returning = w.daily.map(d => d.returning ?? null);
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <div className={PANEL}>
        <h3 className="mb-4 text-xs font-bold text-[var(--text-primary)]">{C.dailyOptionA}</h3>
        <LineChart label={C.dailyBarsLabel(w.days)} {...common} bars name={C.totals.visitors} second={{ name: C.totals.returning, values: returning }} />
      </div>
      <div className={PANEL}>
        <h3 className="mb-4 text-xs font-bold text-[var(--text-primary)]">{C.dailyOptionB}</h3>
        <LineChart label={C.dailyStackLabel(w.days)} {...common} points={stacked} bars stack={{ name: C.totals.returning, restName: C.newVisitors, values: returning }} />
      </div>
    </div>
  );
}

function Period({ w, today }: { w: AnalyticsWindow; today?: AnalyticsToday }) {
  const mapViews = w.pages.find(p => p.name === HOME_PATH)?.value;
  return (
    <>
      <PageSection id={OVERVIEW.id} title={OVERVIEW.nav} intro={C.window(w.days)}>
        <Figures w={w} today={today} />
      </PageSection>
      {w.daily.length > 1 && (
        <PageSection id={DAILY.id} title={DAILY.nav}>
          <DailyCharts w={w} />
        </PageSection>
      )}
      {w.actions.length > 0 && (
        <PageSection id={ACTIONS.id} title={ACTIONS.nav}>
          <div className={`mt-4 ${PANEL}`}><Bars heading={C.actions} rows={w.actions} nameHeader={C.action} valueHeader={C.times} nameOf={actionName} /></div>
          <Filters w={w} />
        </PageSection>
      )}
      <PageSection id={SOURCES.id} title={SOURCES.nav}>
        <div className={`mt-4 ${PANEL}`}><Bars heading={C.sources} rows={w.sources} nameHeader={C.source} valueHeader={C.visitsColumn} nameOf={sourceName} /></div>
      </PageSection>
      <PageSection id={PAGES.id} title={PAGES.nav}>
        <div className={`mt-4 ${PANEL}`}>
          {/* The map's views dwarf every other page's (3,222 against 30 over 28 days), so it's a line above the bars. */}
          {mapViews != null && <p className="mb-4 text-xs leading-5 text-[var(--text-primary)]">{C.mapViews(countText(mapViews))}</p>}
          <Bars heading={C.pages} rows={w.pages.filter(p => p.name !== HOME_PATH)} nameHeader={C.page} valueHeader={C.views} />
        </div>
      </PageSection>
      <PageSection id={WHERE.id} title={WHERE.nav}>
        <div className="mt-4"><Where w={w} /></div>
      </PageSection>
    </>
  );
}

export default function AnalyticsPage() {
  const load = useFetchJson(ANALYTICS_API_URL, d => d as AnalyticsResponse);
  const data: AnalyticsResponse | null = load.state === 'loading' ? null : load.data ?? { available: false };
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  const windows = data?.available ? data.windows : [];
  const w = windows.find(x => x.days === ANALYTICS_MAIN_DAYS);
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens), said once.
  const updatedLine = w && data?.available ? asOfLine(data.asOf, data.staleBecause) : undefined;
  return (
    <DocsPageLayout contents={{ title: C.title, items: w ? SECTIONS.map(s => ({ id: s.id, label: s.nav })) : [], updated: updatedLine }}>
      <PageTitle>{C.title}</PageTitle>
      {updatedLine && <p data-page-updated className="mt-3 text-sm leading-6 text-[var(--text-muted)] lg:hidden">{updatedLine}</p>}
      {w && data?.available && <p className={PAGE_LEAD}>{analyticsIntro(w)}</p>}
      {data == null ? <PageLoadState state="loading" what="analytics" loading={C.loading} onRetry={load.retry} />
        : !w ? <PageLoadState state="error" what="analytics" failed={!data.available && data.reason ? C.unavailableBecause(data.reason) : C.unavailable} onRetry={load.retry} />
          : (
            <>
              <Period w={w} today={data.available ? data.today : undefined} />
              {/* CIV-6851 (Ryan: "should be at the bottom too of the page not the top imo"). */}
              {overCounted(w) && <p className="mt-8 text-sm leading-6 text-[var(--text-muted)]">{C.pageViewsNote(shortDate(PAGE_VIEWS_FIXED_ON) ?? PAGE_VIEWS_FIXED_ON)}</p>}
            </>
          )}
    </DocsPageLayout>
  );
}
