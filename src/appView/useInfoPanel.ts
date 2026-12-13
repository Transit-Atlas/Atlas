import { useState, useEffect, useCallback } from 'react';
import type { Tab, InfoFeatureFilter, OpenInfoOptions, HelpContext } from '../components/InfoPanel';
import type { FeedRefreshMeta } from '../../shared/feedRefresh';
import { OPEN_ABOUT_LIVE_EVENT, OPEN_LATE_LIMIT_EVENT, OPEN_SERVICE_CHANGE_EVENT } from '../../shared/liveWording';
import { explainerFor } from '../../shared/noticeCopy';

/** The About / Info panel's state, its openers and the three window events that open it, in the order App declared them. */
export function useInfoPanel() {
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<Tab>('about');
  const [infoFeatureFilter, setInfoFeatureFilter] = useState<InfoFeatureFilter>('all');
  const [infoHelpContext, setInfoHelpContext] = useState<HelpContext | null>(null);
  const [feedRefreshMeta, setFeedRefreshMeta] = useState<FeedRefreshMeta | null>(null);
  const openInfo = useCallback((tab: Tab = 'about', opts?: OpenInfoOptions) => {
    const featureFilter: InfoFeatureFilter = opts?.featureFilter
      ?? (tab === 'live' ? 'live' : tab === 'history' ? 'history' : 'all');
    setInfoTab(tab === 'live' || tab === 'history' ? 'agencies' : tab);
    setInfoFeatureFilter(featureFilter);
    setInfoHelpContext(opts?.helpTopic ? {
      topic: opts.helpTopic,
      agencyName: opts.agencyName,
      expDateStr: opts.expDateStr,
      listingEndedDate: opts.listingEndedDate,
      listingEnded: opts.listingEnded,
      manualFeedSource: opts.manualFeedSource,
      lastRefreshedAt: opts.lastRefreshedAt,
      lastFeedCheckAt: opts.lastFeedCheckAt,
      expiredFeedCheckCount: opts.expiredFeedCheckCount,
      expiredFeedCheckSince: opts.expiredFeedCheckSince,
      websiteUrl: opts.websiteUrl,
      overrideNote: opts.overrideNote,
      issueUrl: opts.issueUrl,
      rolloutNotice: opts.rolloutNotice,
      filterNotice: opts.filterNotice,
      diversionKey: opts.diversionKey,
    } : null);
    setInfoOpen(true);
  }, []);
  const closeInfo = useCallback(() => {
    setInfoOpen(false);
    setInfoHelpContext(null);
  }, []);
  // Studio's Live app: Learn more opens About at its Live part.
  // CIV-2021: the request is kept here and handed to the panel, which may not be loaded yet when the link fires (it loads
  // lazily on first open, so a listener of its own missed the first click and About opened at the top).
  const [aboutLiveAsk, setAboutLiveAsk] = useState(0);
  useEffect(() => {
    const on = () => { openInfo('about'); setAboutLiveAsk(n => n + 1); };
    window.addEventListener(OPEN_ABOUT_LIVE_EVENT, on);
    return () => window.removeEventListener(OPEN_ABOUT_LIVE_EVENT, on);
  }, [openInfo]);
  // CIV-2222 line B: the no-published-window note's Learn more opens its explainer (N133 → E11).
  useEffect(() => {
    const on = () => openInfo('about', { helpTopic: explainerFor('N133') });
    window.addEventListener(OPEN_LATE_LIMIT_EVENT, on);
    return () => window.removeEventListener(OPEN_LATE_LIMIT_EVENT, on);
  }, [openInfo]);
  // CIV-3478: a diversion-held route's Learn more opens E12; the event's detail names the stored diversion.
  useEffect(() => {
    const on = (e: Event) => openInfo('about', { helpTopic: explainerFor('N134'), diversionKey: (e as CustomEvent<string>).detail });
    window.addEventListener(OPEN_SERVICE_CHANGE_EVENT, on);
    return () => window.removeEventListener(OPEN_SERVICE_CHANGE_EVENT, on);
  }, [openInfo]);
  const toggleInfo = useCallback(() => {
    setInfoOpen(isOpen => {
      if (isOpen) {
        setInfoHelpContext(null);
        return false;
      }
      setInfoTab('about');
      setInfoFeatureFilter('all');
      return true;
    });
  }, []);
  return {
    infoOpen, infoTab, infoFeatureFilter, infoHelpContext, feedRefreshMeta, setFeedRefreshMeta,
    openInfo, closeInfo, toggleInfo, aboutLiveAsk,
  };
}
