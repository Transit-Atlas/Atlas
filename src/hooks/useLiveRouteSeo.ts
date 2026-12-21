import { useEffect } from 'react';
import { ATLAS_MODE } from '../../shared/config';
import { SITE_URL } from '../../shared/seo';
import { liveReportRouteLabel, liveReportTitle } from '../lib/liveReportData';
import { applySeoToDocument } from '../lib/seoDom';
import type { LiveDashboardState } from './useLiveDashboard';

/** A Live route page's tab title and SEO tags (never indexed): the route's own title once its report has loaded, else "agency route". Shared by the Summary and the Full report (CIV-4052). Returns the route title it used, or null while loading. */
export function useLiveRouteSeo(agency: string, route: string, agencyName: string, state: LiveDashboardState): string | null {
  // CIV-6166: the heading's own label (liveReportRouteLabel), so the tab reads the route as the map card does.
  const routeTitle = state.kind === 'done' && state.data.status === 'ready' ? liveReportRouteLabel(state.data, route)?.text ?? null : null;
  useEffect(() => {
    if (!agency || !route) return;
    applySeoToDocument(document, { title: liveReportTitle(routeTitle || `${agencyName} ${route}`, true), description: '', canonicalUrl: `${ATLAS_MODE === 'public' ? SITE_URL : window.location.origin}${window.location.pathname}`, noindex: true, matchedPath: window.location.pathname });
  }, [agency, agencyName, route, routeTitle]);
  return routeTitle;
}
