import type { ReactNode } from 'react';
import { FEATURES } from '../../../shared/config';
import { liveBandData } from '../../../shared/liveDashboard';
import { liveAgencyPath } from '../../hooks/useLiveDashboard';
import { devOnly } from '../../lib/liveReportData';
import PageShell from '../../components/ui/PageShell';
import EmptyPage from '../../components/ui/EmptyPage';
import PillGroup, { PILL_ROW } from '../../components/ui/PillGroup';
import ArrowLink from '../../components/ui/ArrowLink';
import LiveBackLink from './components/LiveBackLink';
import LiveOffNotice from '../../components/LiveOffNotice';
import { directionStopsById } from './components/DirectionStrip';
import LiveDashboardView, { type DashboardPart } from './LiveDashboardView';
import { dirsOf } from './components/sections/figures';
import { livePeriodChoices, type LiveBandSetting } from './components/liveBandNow';
import { busiestDayTrips } from '../../../shared/livePeriods';
import { periodChoices } from '../../components/Interval/pickers';
import { FullAnalysisSections, type FullAnalysisPart, RouteReportHeader, withNiceNames } from './routeReport';
import { BOTH_DIRECTIONS_LABEL, DIRECTION_LABEL, OPEN_LIVE_LABEL, TIME_OF_DAY_LABEL } from '../../../shared/liveWording';
import { loadingText, FILTERS_LABEL } from '../../../shared/noticeCopy';
import { LIVE_PATH } from '../../../shared/pagePaths';
import ReportTopicTabs from './components/ReportTopicTabs';
import type { Selection } from './components/ExploreStrip';
import { buildExploreTopics } from './liveExploreTopics';
import { useLiveExploreData } from './useLiveExploreData';

const Group = PillGroup;

export default function LiveExplorePage() {
  const { agency, route, agencyName, state, gaps, dir, setDir, day, setDay, bandSetting, setBand, band, picked, setPicked, openTopic, setOpenTopic, jumpTo, routeTitle } = useLiveExploreData();
  if (!FEATURES.liveReports) return <LiveOffNotice report />;
  const title = `${agencyName} ${route}`;
  const back = FEATURES.live ? <ArrowLink href={LIVE_PATH}>{OPEN_LIVE_LABEL}</ArrowLink> : null;
  // CIV-1446: every route page, loaded or not (a route held back, an unknown route), leads back to the agency's page.
  const toAgency = <LiveBackLink agencyName={agencyName} href={liveAgencyPath(agency)} />;
  const shell = (body: ReactNode) => <PageShell variant="wide" maxWidth="max-w-[1600px]">{body}</PageShell>;
  if (state.kind === 'loading') return shell(<><div className="mt-24">{toAgency}</div><p className="mt-2 text-sm text-[var(--text-muted)]" aria-busy="true">{loadingText(title)}</p></>);
  if (state.kind === 'error') return <EmptyPage title={title} body={state.reason} action={back} above={toAgency} maxWidth="max-w-[1600px]" />;
  const data = state.data;
  if (data.status !== 'ready') {
    return <EmptyPage title={title} body={data.status === 'no_analysis' ? devOnly(data.reason) : data.reason} action={back} above={toAgency} maxWidth="max-w-[1600px]" />;
  }
  const v3 = (() => { try { return withNiceNames(data.v3); } catch { return data.v3; } })();
  const bandData = liveBandData(v3, band);
  const uncertain = data.uncertainStart ?? [];

  // The strip opens on where delay builds up when the route has such a stretch, else on its first stop.
  const firstDir = dirsOf(v3, dir)[0];
  const fallback: Selection = (() => {
    for (const d of dirsOf(v3, dir)) {
      if (bandData.buildup.find(b => b.directionId === d)?.forms) return { dir: d, kind: 'stretch', mode: 'delay' } as Selection;
    }
    const first = [...directionStopsById(v3, firstDir, band, uncertain).keys()][0];
    return { dir: firstDir, kind: 'stop', stopId: first };
  })();
  const sel: Selection = (() => {
    if (!picked || (dir != null && picked.dir !== dir)) return fallback;
    if (picked.kind === 'stretch') {
      const ok = picked.mode === 'delay' ? bandData.buildup.find(b => b.directionId === picked.dir)?.forms : v3.bunching.find(b => b.directionId === picked.dir)?.bands[band]?.forms;
      return ok ? picked : fallback;
    }
    return picked;
  })();

  // A stop picked in a table opens in the panel, and the strip scrolls into view.
  // Stops off the strip's usual pattern are not on it, so their names stay plain text.
  const onStrip = (d: number, stopId: string) => directionStopsById(v3, d, band, uncertain).has(stopId);
  const pickStop = (d: number, stopId: string) => {
    if (!onStrip(d, stopId)) return;
    setPicked({ dir: d, kind: 'stop', stopId });
    jumpTo('x-strip');
  };

  // The Dashboard's and Full analysis's parts, one at a time (CIV-284).
  const dash = (part: DashboardPart) => (
    <LiveDashboardView v3={v3} data={v3.bands.all} band="all" dir={dir} uncertain={uncertain} filters={null} part={part}
      toFull={hash => jumpTo(hash)} />
  );
  const full = (part: FullAnalysisPart) => (
    <div data-full-analysis><FullAnalysisSections v3={v3} dir={dir} uncertain={uncertain} gaps={gaps} agency={agency} route={route} part={part} /></div>
  );

  const topics = buildExploreTopics({ data, v3, band, dir, day, setDay, uncertain, sel, setPicked, dash, full, pickStop, onStrip });

  return shell(
    <article className="pb-16 pt-10 sm:pt-14">
      <RouteReportHeader toAgency={toAgency} data={data} v3={v3} agency={agency} route={route} title={title} />

      {/* CIV-284 (Ryan: "For that Live Report does a worker want to group all similar information on that page into sections?"):
          the Full report's own parts, the Dashboard's (dash) and Full analysis's (full, data-full-analysis) set side by side by
          what they show, each exactly as it was. The Dashboard's and Full analysis's parts are the whole day; the Direction
          pick applies to all. De-duplication is a later item. */}
      {/* The week. CIV-2128 (Ryan: "Honestly you decide but don't remove any graphics/interactives yet", pick 1a): Full
          analysis's week comparison, the only copy with a heading, then the Dashboard's note on the Direction pick just above
          the pick. Explore's and the Dashboard's copies of the same tiles are gone. */}
      {full('week')}
      {dash('weekNote')}

      <div className={`mt-6 ${PILL_ROW}`} role="group" aria-label={FILTERS_LABEL}>
        <Group label={DIRECTION_LABEL} value={dir == null ? 'both' : String(dir)} onChange={v => setDir(v === 'both' ? null : Number(v))}
          options={[['both', BOTH_DIRECTIONS_LABEL], ...dirsOf(v3, null).map(d => [String(d), v3.directionLabels[String(d)]] as const)]} />
        <Group label={TIME_OF_DAY_LABEL} value={bandSetting} onChange={v => setBand(v as LiveBandSetting)} options={periodChoices(livePeriodChoices(busiestDayTrips([v3.periodTrips]), band), band).map(([key, , name]) => [key, name] as [string, string])} />
      </div>

      <ReportTopicTabs topics={topics} open={openTopic} setOpen={setOpenTopic} label={routeTitle || title} />
    </article>,
  );
}
