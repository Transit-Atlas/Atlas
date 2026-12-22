import { useLivePlace } from './useLivePlace';
import { useEffect, useState } from 'react';
import AppLink from '../../components/ui/AppLink';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { liveRecordingDays } from '../../../shared/liveRecorderFeeds';
import { useLiveAgencyName, useLiveAgencyNames } from '../../hooks/useLiveAgencyName';
import { ATLAS_MODE, FEATURES } from '../../../shared/config';
import { type AgencyHotspotStop, type AgencyHotspotStretch, type AgencyRouteRow, type AgencySummary } from '../../../shared/liveAgency';
import type { LiveAgencyResponse } from '../../../local-api/live-agency';
import { devOnly, liveAgencyDataUrl, liveDataMissing, liveReportTitle } from '../../lib/liveReportData';
import { liveRead } from '../../lib/liveCloudFetch';
import { applySeoToDocument } from '../../lib/seoDom';
import { SITE_URL } from '../../../shared/seo';
import { liveDashboardPath, studioLivePath } from '../../hooks/useLiveDashboard';
import { routesByMode } from '../../../shared/agencyPages';
import { RouteNameCell } from '../../pages/pageParts';
import { agencyKpiTiles } from '../../utils/liveAgencyKpi';
import { weekNotComparableLine } from '../../utils/liveKpi';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { LIVE_AGENCY_URL, currentSearch, linkUpdate, readUrlParam, type LiveSort } from '../../../shared/urlSchema';
import { tidyStopName } from '../../../shared/liveStopName';
import { liveStopName as stop, stretchLabel } from '../../../shared/stopLabel';
import ErrorBoundary from '../../components/ErrorBoundary';
import LiveReportShell from './LiveReportShell';
import PageSection, { PageTable } from '../../components/ui/PageSection';
import ScrollX from '../../components/ui/ScrollX';
import HintLabel from '../../components/ui/HintLabel';
import DataTable, { PAGE_FIGURE_COLUMN_REM, wideFigureColumn } from '../../components/ui/DataTable';
import SortableDataTable from '../../components/ui/SortableDataTable';
import LiveOffNotice from '../../components/LiveOffNotice';
import { KpiTiles } from './LiveDashboardView';
import ArrowLink from '../../components/ui/ArrowLink';
import { SubsectionTitle, PageTitle } from '../../components/ui/PageTitle';
import DevHint from './components/DevHint';
import { ANALYZE_DEV_HINT } from '../../lib/liveReportData';
import { BUNCHING_FORMS_TITLE, BUNCHING_LABEL, DELAY_STARTS_TITLE, DELIVERED_LABEL, DIRECTION_LABEL, LATE_LABEL, LATE_STOPS_TITLE, OPEN_LIVE_LABEL, SERVICE_DELIVERED_TITLE, TRIP_TIME_LABEL, TYPICAL_ADDED, VIEW_ON_LIVE_MAP, bunchPartsText, coveredRoutesText, lateStopsIntro, liveSubtitle, onTimeWindowWords, shareRiseText, runTimeDiffText, runTimeShareText } from '../../../shared/liveWording';
import { mins } from './components/sections/figures';
import MethodSection from './components/sections/MethodSection';
import LateStopsMap from './components/LateStopsMapLazy';
import { LATE_MAP_HINT, LATE_MAP_STOPS, lateStopSpots } from './components/lateStopsMapModel';
import { LIVE_API_NO_ANSWER, LIVE_NO_STOP_TO_RANK_YET, LIVE_NO_STRETCH_STANDS_OUT, LIVE_NO_WEEK_COMPARISON, liveNoAgencyAnalysis, LIVE_AGENCY_ROUTES_INTRO, LIVE_DELAY_STARTS_INTRO, LIVE_BUNCHING_FORMS_INTRO, LAST_WEEK_COLUMN, ROUTES_HEADING, ROUTE_COLUMN, STRETCH_COLUMN, LIVE_DELAY_STRETCHES_CAPTION, LIVE_BUNCHING_STRETCHES_CAPTION, INCREASE_COLUMN } from '../../../shared/noticeCopy';
import { countOf } from '../../../shared/overflowText';
import { percentTenthText, percentText, countText } from '../../../shared/numberText';
import { LIVE_PATH } from '../../../shared/pagePaths';
import { compareRouteNumber } from '../../../shared/sortCompare';

/**
 * One column grid for every table on the page (widths in rem), in the area page's table layout: the figure columns sit
 * right-aligned at the right edge, each this wide, Route and Direction line up from table to table, and the first column
 * takes the rest (FIRST_COL is the least it gets before the table scrolls).
 */
const FIRST_COL = 15, ROUTE_COL = 10, DIR_COL = 6.5, FIGURE_COL = PAGE_FIGURE_COLUMN_REM;

const percentOrDash = (x: number | null) => (x == null ? MISSING_VALUE : percentText(x));

type Sort = LiveSort;
const SORTS: [Sort, string][] = [['late', LATE_LABEL], ['runTime', TRIP_TIME_LABEL], ['bunching', BUNCHING_LABEL], ['delivered', SERVICE_DELIVERED_TITLE]];
/** The value a route is sorted by, highest first. A switch, not an object lookup, so no outside value picks a method. */
function sortValue(sort: Sort, r: AgencyRouteRow): number {
  switch (sort) {
    case 'runTime': return r.runTimeOver ?? -Infinity;
    case 'bunching': return r.bunchingShare ?? -1;
    // Fewest trips delivered first.
    case 'delivered': return -(r.deliveredShare ?? 2);
    default: return r.lateShare ?? -1;
  }
}

/** Fetches nothing while `agency` is empty (Live switched off). */
/** What useLiveAgency gives: loading, an error, or the agency's answer. */
export type LiveAgencyState = { kind: 'loading' } | { kind: 'error'; reason: string; retry: () => void } | { kind: 'done'; data: LiveAgencyResponse };

export function useLiveAgency(agency: string): LiveAgencyState {
  // Kept with the agency it is for (#1764): after a switch, the last agency's answer never shows as the new one's.
  const [held, setHeld] = useState<{ agency: string; state: LiveAgencyState }>({ agency, state: { kind: 'loading' } });
  // CIV-6163: a failed read's Retry reads it again.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!agency) return;
    let live = true;
    const settle = (state: LiveAgencyState) => { if (live) setHeld({ agency, state }); };
    liveRead(liveAgencyDataUrl(agency))
      .then(r => (liveDataMissing(r) ? { status: 'unknown_agency', reason: '' } as LiveAgencyResponse : r.json() as Promise<LiveAgencyResponse>))
      // #1486: an answer for another agency (a local review stub serves TTC's file for any agency) is "no analysis", never shown under this name.
      .then(data => settle({ kind: 'done', data: data.status === 'ready' && data.summary.agency !== agency.toLowerCase() ? { status: 'unknown_agency', reason: '' } : data }))
      .catch(() => settle({ kind: 'error', reason: devOnly(LIVE_API_NO_ANSWER), retry: () => setTries(n => n + 1) }));
    return () => { live = false; };
  }, [agency, tries]);
  const state: LiveAgencyState = held.agency === agency ? held.state : { kind: 'loading' };
  // CIV-1160: an agency Live has no analysis for is named by its own short name ("MiWay"), never the address's slug.
  const name = useLiveAgencyName(agency);
  return state.kind === 'done' && state.data.status === 'unknown_agency' ? { kind: 'done', data: { status: 'unknown_agency', reason: liveNoAgencyAnalysis(name, liveRecordingDays(agency)) } } : state;
}

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <PageSection id={id} title={title} intro={intro}>
      <ErrorBoundary>{children}</ErrorBoundary>
    </PageSection>
  );
}

/** A hotspot's route, in the Routes table's name style, on one line (its direction sits in its own column). */
function HotspotRoute({ s, route }: { s: AgencySummary; route: string }) {
  const r = s.routes.find(x => x.route === route);
  return <AppLink to={liveDashboardPath(s.agency, route)} className="whitespace-nowrap hover:underline"><RouteNameCell shortName={route} longName={r?.longName} mode={r?.mode ?? 3} agencyName={s.agency} /></AppLink>;
}

function RoutesTable({ s }: { s: AgencySummary }) {
  const [sort, setSort] = useState<Sort>(() => readUrlParam(currentSearch(), LIVE_AGENCY_URL.sort) ?? 'late');
  const [reversed, setReversed] = useState(false);
  useEffect(() => { syncUrlParams(linkUpdate(LIVE_AGENCY_URL, { sort })); }, [sort]);
  // A header click sorts worst first; clicking the sorted header again turns the order round.
  const onSort = (key: string) => {
    const next = SORTS.find(([k]) => k === key)?.[0];
    if (!next) return;
    if (next === sort) setReversed(r => !r); else { setSort(next); setReversed(false); }
  };
  const rows = [...s.routes].sort((a, b) => (reversed ? -1 : 1) * (sortValue(sort, b) - sortValue(sort, a)) || compareRouteNumber(a.route, b.route));
  return (
    <>
      {routesByMode(rows.map(r => ({ ...r, mode: r.mode ?? 3 }))).map(group => (
        <div key={group.mode} className="mt-4">
          <SubsectionTitle className="pb-2" ariaHidden>{group.label} <span className="ml-1 font-normal text-[var(--text-muted)]">{group.routes.length}</span></SubsectionTitle>
          {/* The agency page's routes table (ScrollX + the page layout), with each row opening its route's report. */}
          <ScrollX className="-mx-2">
          <DataTable
            caption={`${group.label} ${group.routes.length}`}
            layout="page"
            // On a phone the table fits the screen, leaving out last week's Late, as Live's other tables do (#1151).
            narrowFit
            rowHref={r => liveDashboardPath(s.agency, r.route)}
            sort={{ key: sort, reversed }}
            onSort={onSort}
            rows={group.routes}
            rowKey={r => r.route}
            columns={[
              { key: 'route', header: ROUTE_COLUMN, rowHeader: true, width: FIRST_COL, className: 'font-normal whitespace-nowrap', cell: r => <AppLink to={liveDashboardPath(s.agency, r.route)} className="hover:underline"><RouteNameCell shortName={r.route} longName={r.longName} mode={r.mode} agencyName={s.agency} /></AppLink> },
              { key: 'late', sortable: true, header: LATE_LABEL, width: FIGURE_COL, cell: r => <HintLabel hint={`${countText(r.lateN)} trips this week`} align="right">{percentOrDash(r.lateShare)}</HintLabel> },
              { key: 'lastWeek', header: LAST_WEEK_COLUMN, width: FIGURE_COL, narrowHide: true, className: 'text-[var(--text-muted)]', cell: r => percentOrDash(r.lateLastWeek) },
              wideFigureColumn({ key: 'runTime', sortable: true, header: TRIP_TIME_LABEL, cell: (r: (typeof group.routes)[number]) => (r.runTimeDiffMin != null ? runTimeDiffText(r.runTimeDiffMin, false) : r.runTimeOver == null ? MISSING_VALUE : runTimeShareText(r.runTimeOver)) }),
              { key: 'bunching', sortable: true, header: BUNCHING_LABEL, width: FIGURE_COL, cell: r => (r.bunchingShare != null && r.bunchedShare != null && r.gappedShare != null ? bunchPartsText(r.bunchingShare, r.bunchedShare, r.gappedShare) : percentOrDash(r.bunchingShare)) },
              { key: 'delivered', sortable: true, header: DELIVERED_LABEL, width: FIGURE_COL, cell: r => (r.deliveredShare == null ? MISSING_VALUE : percentTenthText(r.deliveredShare)) },
            ]}
          />
          </ScrollX>
        </div>
      ))}
    </>
  );
}

/**
 * The stops most often late, on a map (CIV-1405): `rows` is the summary's list, worst first. Each stop's card names the
 * route, direction and late share of every listed row at that stop.
 */
function LateStops({ s, rows }: { s: AgencySummary; rows: AgencyHotspotStop[] }) {
  if (!rows.length) return <p className="mt-3 text-sm text-[var(--text-muted)]">{LIVE_NO_STOP_TO_RANK_YET}</p>;
  const spots = lateStopSpots(rows.map(r => ({ key: `${r.route}-${r.directionId}-${r.stopId}`, lonLat: r.lat != null && r.lon != null ? [r.lon, r.lat] : null, name: stop(r.name), line: `${r.route} ${tidyStopName(r.direction)}: ${percentOrDash(r.lateShare)} late`, lateShare: r.lateShare })));
  return <LateStopsMap spots={spots} routes={{ agency: s.agency }} label={`Map of the ${countOf(rows.length, 'stop')} most often late`} className="mt-6" />;
}

/** Without `valueHeader` the table has no value column and keeps the summary's order (largest first). */
function StretchTable({ s, rows, caption, valueHeader, format }: { s: AgencySummary; rows: AgencyHotspotStretch[]; caption: string; valueHeader?: string; format?: (r: AgencyHotspotStretch) => string }) {
  if (!rows.length) return <p className="mt-3 text-sm text-[var(--text-muted)]">{LIVE_NO_STRETCH_STANDS_OUT}</p>;
  return (
    <PageTable>
      <SortableDataTable
        narrowFit={!!valueHeader}
        caption={caption}
        // With no number column the table keeps the shared widths and ends short of the edge.
        layout={valueHeader ? 'page' : 'fixed'}
        rows={rows}
        defaultSort={valueHeader ? 'value' : undefined}
        rowKey={r => `${r.route}-${r.directionId}-${r.fromStopId}-${r.toStopId}`}
        columns={[
          { key: 'stretch', header: STRETCH_COLUMN, rowHeader: true, width: FIRST_COL, className: 'font-normal break-words', cell: r => { const name = stretchLabel(tidyStopName(r.fromName), tidyStopName(r.toName)); return <span title={name}>{name}</span>; } },
          { key: 'route', header: ROUTE_COLUMN, width: ROUTE_COL, align: 'left' as const, className: 'truncate', cell: r => <HotspotRoute s={s} route={r.route} /> },
          { key: 'dir', header: DIRECTION_LABEL, width: DIR_COL, align: 'left' as const, narrowHide: !!valueHeader, cell: r => tidyStopName(r.direction) },
          ...(valueHeader && format ? [{ key: 'value', header: valueHeader, width: FIGURE_COL, worst: (r: AgencyHotspotStretch) => r.value, cell: (r: AgencyHotspotStretch) => <span className="whitespace-nowrap">{format(r)}</span> }] : []),
        ]}
      />
    </PageTable>
  );
}

export default function LiveAgencyPage() {
  const { agency } = useLivePlace();
  const { name: agencyName, title: agencyTitle } = useLiveAgencyNames(agency);
  // Live off: no request at all, only the notice.
  const state = useLiveAgency(FEATURES.liveReports ? agency : '');
  useEffect(() => {
    if (!agency) return;
    applySeoToDocument(document, { title: liveReportTitle(agencyName), description: '', canonicalUrl: `${ATLAS_MODE === 'public' ? SITE_URL : window.location.origin}${window.location.pathname}`, noindex: true, matchedPath: window.location.pathname });
  }, [agency, agencyName]);
  if (!FEATURES.liveReports) return <LiveOffNotice report />;
  // The page title is the agency's full name, as on the map's agency page; the short name stays in the subtitle and tab title (CIV-1448).
  const name = agencyTitle;
  const back = FEATURES.live ? <ArrowLink href={LIVE_PATH}>{OPEN_LIVE_LABEL}</ArrowLink> : null;
  if (state.kind === 'loading') return <LiveReportShell loadingTitle={agencyName} />;
  if (state.kind === 'error') return <LiveReportShell loadingTitle={agencyName} failed={{ title: name, action: back, onRetry: state.retry }} />;
  if (state.data.status !== 'ready') {
    const reason = state.data.status === 'no_analysis' ? devOnly(state.data.reason) : state.data.status === 'unknown_agency' ? liveNoAgencyAnalysis(agencyName, liveRecordingDays(agency)) : (state.data as { reason: string }).reason;
    return <LiveReportShell empty={{ title: name, body: reason, action: back }} />;
  }
  const s = state.data.summary;
  const coverage = coveredRoutesText(agencyName, s.routes);
  const w = s.weekly;
  const dates = w?.thisWeek.dates ?? [];
  const tiles = agencyKpiTiles(s);
  return (
    <LiveReportShell>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <PageTitle>{name}</PageTitle>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {liveSubtitle({ thisWeek: dates, lastWeek: w?.comparable ? w.lastWeek.dates : null, middle: coverage, agency: agencyName })}
            </p>
          </div>
          {FEATURES.studio && <ArrowLink href={studioLivePath(agency)} className="shrink-0 whitespace-nowrap">{VIEW_ON_LIVE_MAP}</ArrowLink>}
        </div>
        <ErrorBoundary>
          {w && tiles.length
            ? <KpiTiles tiles={tiles} caption={weekNotComparableLine({ ...w, health: [] })} />
            : <><p className="mt-5 text-sm text-[var(--text-muted)]">{LIVE_NO_WEEK_COMPARISON}</p><DevHint hint={ANALYZE_DEV_HINT} /></>}
        </ErrorBoundary>

        <Section id="agency-routes" title={ROUTES_HEADING} intro={LIVE_AGENCY_ROUTES_INTRO}>
          <RoutesTable s={s} />
        </Section>

        <Section id="agency-stops" title={LATE_STOPS_TITLE} intro={`${lateStopsIntro(Math.min(s.worstStops.length, LATE_MAP_STOPS), { scope: 'agency', dates, window: onTimeWindowWords(s.agency) })} ${LATE_MAP_HINT}`}>
          <LateStops s={s} rows={s.worstStops.slice(0, LATE_MAP_STOPS)} />
        </Section>

        <Section id="agency-delay" title={DELAY_STARTS_TITLE} intro={LIVE_DELAY_STARTS_INTRO}>
          <StretchTable s={s} rows={s.delayStarts} caption={LIVE_DELAY_STRETCHES_CAPTION} valueHeader={TYPICAL_ADDED} format={r => mins(r.value)} />
        </Section>

        <Section id="agency-bunching" title={BUNCHING_FORMS_TITLE} intro={LIVE_BUNCHING_FORMS_INTRO}>
          <StretchTable s={s} rows={s.bunchingForms} caption={LIVE_BUNCHING_STRETCHES_CAPTION} valueHeader={INCREASE_COLUMN} format={shareRiseText} />
        </Section>

        <MethodSection scope="agency" s={s} agencyName={agencyName} />
    </LiveReportShell>
  );
}
