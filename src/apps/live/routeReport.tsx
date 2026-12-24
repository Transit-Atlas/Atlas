import { type ReactNode } from 'react';
import { MAP_BADGE, MAP_PILL_HEIGHT, MAP_BADGE_LABEL } from '../../styles';
import { dateRange } from '../../../shared/dateText';
import { useLiveAgencyName } from '../../hooks/useLiveAgencyName';
import { FEATURES } from '../../../shared/config';
import {
  freshness, goodDayCounts,
  type DashboardBand, type DashboardBandData, type LiveDashboardResponse, type LiveV3, type UncertainStart,
} from '../../../shared/liveDashboard';
import { studioLivePath } from '../../hooks/useLiveDashboard';
import { useLiveGaps } from '../../hooks/useLiveGaps';
import { liveReportRouteLabel } from '../../lib/liveReportData';
import { RouteTitleName } from '../../components/RouteRowName';
import DevHint from './components/DevHint';
import { tidyStopName } from '../../../shared/liveStopName';
import ErrorBoundary from '../../components/ErrorBoundary';
import { KpiRow } from './LiveDashboardView';
import ArrowLink from '../../components/ui/ArrowLink';
import { PageTitle } from '../../components/ui/PageTitle';
import { BUNCHING_FORMS_TITLE, DELAY_STARTS_TITLE, EXTRA_WAIT_LABEL, LATE_BY_HOUR_TITLE, LATE_STOPS_TITLE, SERVICE_DELIVERED_TITLE, TRIP_TIME_LABEL, VIEW_ON_LIVE_MAP, WEEK_COMPARE_TITLE, liveSubtitle } from '../../../shared/liveWording';
import Section from './components/sections/Section';
import LateByHourSection from './components/sections/LateByHourSection';
import RunTimeSection from './components/sections/RunTimeSection';
import WorstStopsSection from './components/sections/WorstStopsSection';
import BuildupSection from './components/sections/BuildupSection';
import BunchingSection from './components/sections/BunchingSection';
import DeliveredSection from './components/sections/DeliveredSection';
import ExtraWaitSection from './components/sections/ExtraWaitSection';
import { liveDrawError } from '../../../shared/noticeCopy';
import { LATE_MAP_STOPS } from './components/lateStopsMapModel';
import { countText } from '../../../shared/numberText';


/** The stop-name fields of a v3 file; every one of them is shown in normal case. */
const NAME_KEYS = new Set(['name', 'fromName', 'toName']);
/** Big per-stop number tables that hold no names, left alone. */
const NO_NAMES = new Set(['stopHours', 'segmentLines']);
const niceDeep = (x: unknown, key = ''): unknown => {
  if (typeof x === 'string') return NAME_KEYS.has(key) ? tidyStopName(x) : x;
  if (Array.isArray(x)) return x.map(v => niceDeep(v, key));
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, NO_NAMES.has(k) ? v : niceDeep(v, k)]));
  return x;
};
/**
 * Stop names come upper-case or mixed from the feed (the TTC analysis has "RONCESVALLES AVE AT HOWARD PARK AVE SOUTH SIDE");
 * this is the one place every Live surface gets them in normal case, wherever a name sits in the file (stops, bands, build-up,
 * bunching, extra wait, patterns, run time stretches and branches).
 */
export function withNiceNames(v3: LiveV3): LiveV3 {
  return niceDeep(v3) as LiveV3;
}

export type Ready = Extract<LiveDashboardResponse, { status: 'ready' }>;


/** This week against last week: five tiles, each a number, a label and a change chip coloured only beyond normal noise. */
function WeekCompare({ v3 }: { v3: LiveV3 }) {
  // The dashboard's own tiles (labels, change chips, noise rule), so the two views always match.
  return (
    <Section id="week" title={WEEK_COMPARE_TITLE}>
      <KpiRow v3={v3} />
    </Section>
  );
}

/** The route pages' subtitle (full analysis and explore): the week, the trip count, where the figures come from. */
export function routeSubtitle(v3: LiveV3, /** The agency's short name (useLiveAgencyName). */ agencyName: string): string {
  const w = v3.weekly;
  // CIV-1445: "Week of" and its trip count cover this week only, the trips the Late tile counts. A file with no weekly
  // figures still names its whole window.
  const thisWeek = w?.thisWeek.dates.length ? w.thisWeek.dates : v3.window.dates;
  const trips = w?.thisWeek.late ? w.thisWeek.late.n : goodDayCounts(v3).runs;
  return liveSubtitle({ thisWeek, lastWeek: w?.comparable ? w.lastWeek.dates : null, middle: `${countText(trips)} trips`, agency: agencyName, upTo: v3.window.dates[v3.window.dates.length - 1] });
}

/**
 * The subtitle line. Its "data up to Oct 14" segment stays the line's own plain grey, as the pill does (Ryan, CIV-2007:
 * the date says it). When the analysis is stale it carries role=status, and the age ("Data up to Oct 14, 3 days ago.")
 * is its hover text, not a line of its own.
 */
export function RouteSubtitle({ v3, agency, route }: { v3: LiveV3; agency: string; route: string }) {
  const f = freshness(v3, route, Date.now());
  const line = routeSubtitle(v3, useLiveAgencyName(agency));
  const at = line.lastIndexOf(' · data up to ');
  if (!f.stale) return <>{line}</>;
  if (at < 0) return <>{line}{line ? ' · ' : ''}<span role="status" title={f.text}>{f.text}</span></>;
  return <>{line.slice(0, at)} · <span role="status" title={f.text}>{line.slice(at + 3)}</span></>;
}

/**
 * "data up to Oct 14" alone, for a header with no subtitle line (the tool). The date alone, always plain grey (Ryan,
 * CIV-2007); when the analysis is stale it keeps role=status and the age as its hover text.
 */
export function DataUpTo({ dates, route = '', pill = false }: { dates: readonly string[]; route?: string; /** In the map's pill (MAP_BADGE), as the loading pill. */ pill?: boolean }) {
  const last = dates[dates.length - 1];
  if (!last) return null;
  const f = freshness({ window: { dates } } as LiveV3, route, Date.now());
  const text = `Data up to ${dateRange(last, last)}`;
  if (pill) {
    return (
      <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`} {...(f.stale ? { role: 'status', title: f.text } : {})}>
        <span className={MAP_BADGE_LABEL}>{text}</span>
      </div>
    );
  }
  return <span className="text-sm text-[var(--text-muted)]" {...(f.stale ? { role: 'status', title: f.text } : {})}>{text}</span>;
}

/** The rebuild command for a stale analysis: developer hints only (?dev=1), under the header. */
export function RouteDevHint({ v3, route }: { v3: LiveV3; route: string }) {
  return <DevHint hint={freshness(v3, route, Date.now()).devHint} className="mt-2" />;
}

/**
 * A route report's header, shared by the Summary and the Full report (CIV-2083): the way back to the agency, the
 * title, the subtitle, the link to the live map, the developer hint and the report's note.
 */
export function RouteReportHeader({ toAgency, data, v3, agency, route, title }: { toAgency: ReactNode; data: Ready; v3: LiveV3; agency: string; route: string; title: string }) {
  const routeLabel = liveReportRouteLabel(data, route);
  return (
    <>
      <div className="mb-2">{toAgency}</div>
      <div className="flex flex-col gap-1 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-4">
        <div className="min-w-0"><PageTitle>{routeLabel ? <RouteTitleName label={routeLabel} /> : title}</PageTitle></div>
        <p className="m-0 text-sm text-[var(--text-muted)] sm:col-span-2 sm:row-start-2">
          <RouteSubtitle v3={v3} agency={agency} route={route} />
        </p>
        {FEATURES.studio && <ArrowLink href={studioLivePath(agency, route)} className="mt-3 shrink-0 whitespace-nowrap sm:col-start-2 sm:row-start-1 sm:mt-0">{VIEW_ON_LIVE_MAP}</ArrowLink>}
      </div>
      <RouteDevHint v3={v3} route={route} />
      {data.note && <p className="mt-4 max-w-3xl text-sm font-bold text-[var(--status-caution-text)]">{data.note}</p>}
    </>
  );
}

export const BOUNDARY = liveDrawError;

/**
 * CIV-284 (Ryan: "1 but don't delete or edit any of the content in each page yet"): Full analysis's sections, exactly as
 * they were, now drawn in the Full report (LiveExplorePage) below the Dashboard's. Always the whole day.
 */
/** Full analysis's parts, so the Full report can set each beside the same kind of figure (CIV-284). */
export type FullAnalysisPart = 'week' | 'lateHours' | 'tripTime' | 'delays' | 'lateStops' | 'wait' | 'bunching' | 'delivered';

export function FullAnalysisSections({ v3, dir, uncertain, gaps, agency, route, part }: { v3: LiveV3; dir: number | null; uncertain: UncertainStart[]; gaps: ReturnType<typeof useLiveGaps>; agency: string; route: string; /** One part only; all of them, in order, without it. */ part?: FullAnalysisPart }) {
  const band: DashboardBand = 'all';
  const bandData = v3.bands?.[band] as DashboardBandData;
  const on = (p: FullAnalysisPart) => part == null || part === p;
  return (<>
        {on('week') && <ErrorBoundary label={BOUNDARY(WEEK_COMPARE_TITLE)}><WeekCompare v3={v3} /></ErrorBoundary>}
        {on('lateHours') && <ErrorBoundary label={BOUNDARY(LATE_BY_HOUR_TITLE)}><LateByHourSection chart="bars" id="b1" title={LATE_BY_HOUR_TITLE} v3={v3} data={bandData} band={band} dir={dir} /></ErrorBoundary>}
        {on('tripTime') && <ErrorBoundary label={BOUNDARY(TRIP_TIME_LABEL)}><RunTimeSection v3={v3} band={band} dir={dir} detail="full" id="runtime" /></ErrorBoundary>}
        {on('delays') && <ErrorBoundary label={BOUNDARY(DELAY_STARTS_TITLE)}><BuildupSection v3={v3} data={bandData} dir={dir} uncertain={uncertain} detail="full" /></ErrorBoundary>}
        {on('lateStops') && <ErrorBoundary label={BOUNDARY(LATE_STOPS_TITLE)}><WorstStopsSection v3={v3} data={bandData} dir={dir} uncertain={uncertain} limit={LATE_MAP_STOPS} map={{ agency, route }} columns="full" title={LATE_STOPS_TITLE} id="b2" intro notRanked /></ErrorBoundary>}
        {on('wait') && <ErrorBoundary label={BOUNDARY(EXTRA_WAIT_LABEL)}><ExtraWaitSection v3={v3} band={band} dir={dir} detail="full" /></ErrorBoundary>}
        {on('bunching') && <ErrorBoundary label={BOUNDARY(BUNCHING_FORMS_TITLE)}><BunchingSection v3={v3} dir={dir} band={band} gaps={gaps} detail="full" uncertain={uncertain} /></ErrorBoundary>}
        {on('delivered') && <ErrorBoundary label={BOUNDARY(SERVICE_DELIVERED_TITLE)}><DeliveredSection v3={v3} dir={dir} detail="full" /></ErrorBoundary>}
  </>);
}
