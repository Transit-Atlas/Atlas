import { useLivePlace } from './useLivePlace';
import { useEffect, useState } from 'react';
import { useLiveAgencyName } from '../../hooks/useLiveAgencyName';
import { FEATURES } from '../../../shared/config';
import { useLiveRouteSeo } from '../../hooks/useLiveRouteSeo';
import { useLiveDashboard, liveAgencyPath } from '../../hooks/useLiveDashboard';
import { devOnly } from '../../lib/liveReportData';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { LIVE_ROUTE_URL, currentSearch, linkUpdate, readLink, readUrlParam } from '../../../shared/urlSchema';
import ErrorBoundary from '../../components/ErrorBoundary';
import LiveOffNotice from '../../components/LiveOffNotice';
import LiveReportShell, { withNiceNamesOrRaw } from './LiveReportShell';
import LiveDashboardView from './LiveDashboardView';
import LiveExplorePage from './LiveExplorePage';
import ArrowLink from '../../components/ui/ArrowLink';
import LiveBackLink from './components/LiveBackLink';
import { OPEN_LIVE_LABEL, excludingText } from '../../../shared/liveWording';
import MethodSection from './components/sections/MethodSection';
import { routeLeftOut } from './components/sections/LateByHourSection';
import { LIVE_METHOD_DRAW_ERROR, liveNoRoute } from '../../../shared/noticeCopy';
import { LIVE_PATH } from '../../../shared/pagePaths';
import { RouteReportHeader } from './routeReport';

/** The Summary (CIV-284): the route page's default, and every shared link's landing page. Its Full report link opens the Full report. */
function SummaryPage({ onFull }: { onFull: (hash: string) => void }) {
  const { agency, route } = useLivePlace();
  const agencyName = useLiveAgencyName(agency);
  const state = useLiveDashboard(FEATURES.liveReports ? agency : null, route);
  // The whole day, both directions; a direction, day and period in the address are kept for the Full report it links to
  // (CIV-6349: the Summary cleared ?day= and the period, so a link's period was lost on the way to the Full report).
  const [link] = useState(() => readLink(currentSearch(), LIVE_ROUTE_URL));
  useEffect(() => { syncUrlParams(linkUpdate(LIVE_ROUTE_URL, { band: link.band ?? null, day: link.day ?? null, dir: link.dir ?? null, view: 'lite' })); }, [link]);
  const dir = link.dir ?? null;
  useLiveRouteSeo(agency, route, agencyName, state);
  if (!FEATURES.liveReports) return <LiveOffNotice report />;
  const title = `${agencyName} ${route}`;
  const back = FEATURES.live ? <ArrowLink href={LIVE_PATH}>{OPEN_LIVE_LABEL}</ArrowLink> : null;
  // CIV-1446: every route page, loaded or not (a route held back, an unknown route), leads back to the agency's page.
  const toAgency = <LiveBackLink agencyName={agencyName} href={liveAgencyPath(agency)} />;
  if (state.kind === 'loading') return <LiveReportShell above={toAgency} loadingTitle={title} />;
  if (state.kind === 'error') return <LiveReportShell above={toAgency} loadingTitle={title} failed={{ title, action: back, onRetry: state.retry }} />;
  const data = state.data;
  if (data.status !== 'ready') {
    return <LiveReportShell above={toAgency} empty={{ title, body: data.status === 'no_analysis' ? devOnly(data.reason) : data.status === 'unknown_route' ? liveNoRoute(route, agencyName) : data.reason, action: back }} />;
  }
  const v3 = withNiceNamesOrRaw(data.v3);
  const uncertain = data.uncertainStart ?? [];
  return (
    <LiveReportShell>
        <RouteReportHeader toAgency={toAgency} data={data} v3={v3} agency={agency} route={route} title={title} />
        <LiveDashboardView lite v3={v3} data={v3.bands.all} band="all" dir={dir} uncertain={uncertain} filters={null} toFull={onFull} />
        {/* One METHOD_TITLE for the Summary and the Full report alike, every line of the method (CIV-308). */}
        {/* #1490: the Summary names the left-out days on late by hour (its All days note); the method doesn't repeat them. */}
        <ErrorBoundary label={LIVE_METHOD_DRAW_ERROR}><MethodSection scope="route" data={data} namedAbove={excludingText(routeLeftOut(v3))} /></ErrorBoundary>
    </LiveReportShell>
  );
}

/** The views that open the Full report (LiveExplorePage): its own, and the retired Dashboard's and Full analysis's (CIV-284). */
const FULL_REPORT_VIEWS: ReadonlySet<string> = new Set(['explore', 'dashboard', 'analysis']);

/** ?view=explore (and the old dashboard and analysis views) opens the Full report; everything else is the Summary above. */
export default function LiveRoutePage() {
  const [full, setFull] = useState(() => FULL_REPORT_VIEWS.has(readUrlParam(currentSearch(), LIVE_ROUTE_URL.view) ?? ''));
  const openFull = (hash: string) => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash ? `#${hash}` : ''}`);
    setFull(true);
  };
  return full ? <LiveExplorePage /> : <SummaryPage onFull={openFull} />;
}
