import type { ReactNode } from 'react';
import { liveBandData, type DashboardBand, type DayKind, type LiveV3, type UncertainStart } from '../../../shared/liveDashboard';
import ErrorBoundary from '../../components/ErrorBoundary';
import PillGroup from '../../components/ui/PillGroup';
import { DAYS } from './components/sections/figures';
import WorstStopsSection from './components/sections/WorstStopsSection';
import RunTimeSection from './components/sections/RunTimeSection';
import LateByHourSection from './components/sections/LateByHourSection';
import MethodSection from './components/sections/MethodSection';
import DeliveredSection from './components/sections/DeliveredSection';
import ExtraWaitSection from './components/sections/ExtraWaitSection';
import BunchingSection from './components/sections/BunchingSection';
import BuildupSection from './components/sections/BuildupSection';
import { BOUNDARY, type FullAnalysisPart, type Ready } from './routeReport';
import { ALONG_ROUTE_TITLE, BUNCHING_FORMS_TITLE, DELAY_STARTS_TITLE, EXTRA_WAIT_LABEL, LATE_BY_HOUR_TITLE, LATE_STOPS_TITLE, SERVICE_DELIVERED_TITLE, TRIP_TIME_LABEL, METHOD_TITLE } from '../../../shared/liveWording';
import { LIVE_METHOD_DRAW_ERROR, DAY_LABEL } from '../../../shared/noticeCopy';
import type { ReportTopic } from './components/ReportTopicTabs';
import type { DashboardPart } from './LiveDashboardView';
import { Main, type Selection } from './components/ExploreStrip';

const Group = PillGroup;

/** CIV-6367: the map's kinds of day, with All days. */
export type Day = DayKind;

/** The Full report's topics (CIV-284's grouping), shown one at a time as tabs (CIV-2156). */
export type TopicKey = 'route' | 'lateHours' | 'lateStops' | 'tripTime' | 'delays' | 'wait' | 'bunching' | 'delivered' | 'method';
/**
 * CIV-2156: the topic holding each part a link or a picked stop jumps to (the strip, the Summary's "Every stop" #b2, an
 * old ?view=analysis#b1/#runtime), so the tab opens before the page scrolls to it.
 */
export const ANCHOR_TOPIC: Readonly<Record<string, TopicKey>> = {
  'x-strip': 'route', 'x-late': 'lateHours', b1: 'lateHours', 'x-stops': 'lateStops', b2: 'lateStops', 'x-runtime': 'tripTime', runtime: 'tripTime',
};

/** What the topic list is built from: the loaded report and the page's current picks. */
export interface ExploreTopicsInput {
  data: Ready;
  v3: LiveV3;
  band: DashboardBand;
  dir: number | null;
  day: Day;
  setDay: (d: Day) => void;
  uncertain: UncertainStart[];
  sel: Selection;
  setPicked: (s: Selection) => void;
  dash: (part: DashboardPart) => ReactNode;
  full: (part: FullAnalysisPart) => ReactNode;
  pickStop: (d: number, stopId: string) => void;
  onStrip: (d: number, stopId: string) => boolean;
}

export function buildExploreTopics({ data, v3, band, dir, day, setDay, uncertain, sel, setPicked, dash, full, pickStop, onStrip }: ExploreTopicsInput): ReportTopic<TopicKey>[] {
  const bandData = liveBandData(v3, band);
  // The report's topics, in order, each with every part it had (CIV-284's grouping), one at a time as tabs (CIV-2156).
  return [
    { key: 'route', title: ALONG_ROUTE_TITLE, body: <>
      <ErrorBoundary label={BOUNDARY(ALONG_ROUTE_TITLE)}>
        <Main v3={v3} band={band} dir={dir} uncertain={uncertain} sel={sel} setSel={setPicked} />
      </ErrorBoundary>
      {dash('strip')}
    </> },
    { key: 'lateHours', title: LATE_BY_HOUR_TITLE, body: <>
      <LateByHourSection chart="bars" id="x-late" shrink title={LATE_BY_HOUR_TITLE} v3={v3} data={bandData} band={band} dir={dir} day={day} boundary={BOUNDARY(LATE_BY_HOUR_TITLE)}
        before={<div className="mt-3"><Group label={DAY_LABEL} value={day} onChange={v => setDay(v as Day)} options={DAYS} /></div>} />
      {dash('lateHours')}
      {full('lateHours')}
    </> },
    { key: 'lateStops', title: LATE_STOPS_TITLE, body: <>
      <WorstStopsSection v3={v3} data={bandData} dir={dir} uncertain={uncertain} limit={10} columns="full" title={LATE_STOPS_TITLE} id="x-stops" shrink boundary={BOUNDARY(LATE_STOPS_TITLE)} onPick={pickStop} canPick={onStrip} />
      {/* CIV-2128 pick 4a: the Dashboard's five stops were the top 5 of Explore's table; the table and the map stay. */}
      {full('lateStops')}
    </> },
    { key: 'tripTime', title: TRIP_TIME_LABEL, body: <>
      <RunTimeSection v3={v3} band={band} dir={dir} detail="compact" id="x-runtime" shrink boundary={BOUNDARY(TRIP_TIME_LABEL)} />
      {dash('tripTime')}
      {full('tripTime')}
    </> },
    { key: 'delays', title: DELAY_STARTS_TITLE, body: <>
      <BuildupSection v3={v3} data={bandData} dir={dir} uncertain={uncertain} detail="compact" boundary={BOUNDARY(DELAY_STARTS_TITLE)} />
      {full('delays')}
    </> },
    { key: 'wait', title: EXTRA_WAIT_LABEL, body: <>
      <ExtraWaitSection v3={v3} band={band} dir={dir} detail="compact" boundary={BOUNDARY(EXTRA_WAIT_LABEL)} />
      {full('wait')}
    </> },
    { key: 'bunching', title: BUNCHING_FORMS_TITLE, body: <>
      <BunchingSection v3={v3} dir={dir} band={band} detail="compact" boundary={BOUNDARY(BUNCHING_FORMS_TITLE)} />
      {full('bunching')}
    </> },
    { key: 'delivered', title: SERVICE_DELIVERED_TITLE, body: <>
      <DeliveredSection v3={v3} dir={dir} detail="compact" boundary={BOUNDARY(SERVICE_DELIVERED_TITLE)} />
      {full('delivered')}
    </> },
    // How this is measured: one copy, Explore's (CIV-2128 pick 10a; the three were the same block).
    { key: 'method', title: METHOD_TITLE, body: <ErrorBoundary label={LIVE_METHOD_DRAW_ERROR}><MethodSection scope="route" data={data} /></ErrorBoundary> },
  ];
}
