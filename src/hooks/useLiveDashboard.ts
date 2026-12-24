import { useEffect, useState } from 'react';
import type { LiveDashboardResponse } from '../../shared/liveDashboard';
import { devOnly } from '../lib/liveReportData';
import { fetchLiveDashboard } from '../lib/liveDashboardFetch';
import { LIVE_PATH } from '../../shared/pagePaths';
import { studioPath } from '../../shared/studioAgencies';
import { LIVE_API_NO_ANSWER } from '../../shared/noticeCopy';

export type LiveDashboardState =
  | { kind: 'loading' }
  | { kind: 'error'; reason: string; retry: () => void }
  | { kind: 'done'; data: LiveDashboardResponse };

/** The Live route dashboard's data and whether it exists (the cloud reader in dev, the published JSON on R2 in builds). Shared by the full page and the route card, so their numbers cannot differ. */
export function useLiveDashboard(agency: string | null | undefined, route: string | null | undefined): LiveDashboardState {
  const [state, setState] = useState<LiveDashboardState>({ kind: 'loading' });
  // CIV-6163: a failed read's Retry reads it again.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!agency || !route) return;
    let live = true;
    setState({ kind: 'loading' });
    fetchLiveDashboard(agency, route)
      .then(data => { if (live) setState({ kind: 'done', data }); })
      .catch(() => { if (live) setState({ kind: 'error', reason: devOnly(LIVE_API_NO_ANSWER), retry: () => setTries(n => n + 1) }); });
    return () => { live = false; };
  }, [agency, route, tries]);
  return state;
}

/** The agency's Live page: where a route page's "← TTC" goes (CIV-1446). */
export const liveAgencyPath = (agency: string) => `${LIVE_PATH}/${encodeURIComponent(agency)}`;

/** The page's URL for a route's full analysis. */
export const liveDashboardPath = (agency: string, route: string) => `${LIVE_PATH}/${encodeURIComponent(agency)}/${encodeURIComponent(route)}`;

/** Where "View on Live map" goes (#1153): Studio's Live page, with the route picked when given (CIV-3481: the old Live tool page is retired). */
export const studioLivePath = (agency: string, route?: string | null) => studioPath({ page: 'live', agency, route: route ?? null });
