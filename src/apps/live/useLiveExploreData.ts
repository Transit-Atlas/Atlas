import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useLiveAgencyName } from '../../hooks/useLiveAgencyName';
import { FEATURES } from '../../../shared/config';
import { useLiveRouteSeo } from '../../hooks/useLiveRouteSeo';
import { useLiveDashboard } from '../../hooks/useLiveDashboard';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { LIVE_ROUTE_URL, currentSearch, linkUpdate, readLink } from '../../../shared/urlSchema';
import { useLiveGaps } from '../../hooks/useLiveGaps';
import { useLiveBand, type LiveBandSetting } from './components/liveBandNow';
import { NOW_PERIOD } from '../../utils/nowPeriod';
import { useAgencies } from '../../hooks/useAgencies';
import type { Selection } from './components/ExploreStrip';
import { ANCHOR_TOPIC, type Day, type TopicKey } from './liveExploreTopics';

/** The Full report's data and the page's picks (direction, day, time of day, topic tab, picked stop), with the jump-to-a-part handling. */
export function useLiveExploreData() {
  const { agency = '', route = '' } = useParams();
  const agencyName = useLiveAgencyName(agency);
  const state = useLiveDashboard(FEATURES.liveReports ? agency : null, route);
  const gaps = useLiveGaps(FEATURES.liveReports ? agency : null, route);
  const [link] = useState(() => readLink(currentSearch(), LIVE_ROUTE_URL));
  const [dir, setDir] = useState<number | null>(() => link.dir ?? null);
  const [day, setDay] = useState<Day>(() => link.day ?? 'all');
  const { agencies } = useAgencies();
  // CIV-4422: Time opens on Now (band=now, or no band), which follows the clock as the map's Now does; picking a band holds it.
  const [bandSetting, setBand] = useState<LiveBandSetting>(() => link.band ?? NOW_PERIOD);
  const band = useLiveBand(bandSetting, agencies.find(a => a.slug === agency)?.timezone);
  const [picked, setPicked] = useState<Selection | null>(null);
  // CIV-2156: the topic tab showing, and a part to scroll to once its tab has drawn.
  const [openTopic, setOpenTopic] = useState<TopicKey>(() => ANCHOR_TOPIC[window.location.hash.slice(1)] ?? 'route');
  const [jump, setJump] = useState<{ id: string; smooth: boolean } | null>(null);
  const jumpTo = (id: string, smooth = true) => {
    const topic = ANCHOR_TOPIC[id];
    if (topic) setOpenTopic(topic);
    setJump({ id, smooth });
  };
  useEffect(() => {
    if (!jump) return;
    document.getElementById(jump.id)?.scrollIntoView(jump.smooth ? { behavior: 'smooth', block: 'start' } : undefined);
    setJump(null);
  }, [jump, openTopic]);
  useEffect(() => { syncUrlParams(linkUpdate(LIVE_ROUTE_URL, { view: 'explore', dir, day, band: bandSetting })); }, [dir, day, bandSetting]);
  // A link to a part of the page (the Summary's "Every stop", an old ?view=analysis#b2) lands on it once the page has drawn.
  useEffect(() => {
    if (state.kind !== 'done' || !window.location.hash) return;
    jumpTo(window.location.hash.slice(1), false);
  }, [state.kind]);
  const routeTitle = useLiveRouteSeo(agency, route, agencyName, state);
  return { agency, route, agencyName, state, gaps, dir, setDir, day, setDay, bandSetting, setBand, band, picked, setPicked, openTopic, setOpenTopic, jumpTo, routeTitle };
}
