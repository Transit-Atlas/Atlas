import { LIVE_ANALYSIS_ROUTES } from './livePollingConfig';
import { LIVE_DASHBOARD_HOLD } from './liveDashboard';
import { LIVE_PATH } from './pagePaths';

/**
 * The exact addresses of the published Live report pages: each agency page and each route page live:publish writes
 * (analysed routes and held ones), with and without a trailing slash. vercel.json sends /apps/live/<agency>[/<route>] to
 * each page's prerendered file through one pattern (seo.ts LIVE_ROUTE_SOURCES, CIV-4895), so an address with no
 * published page still gets a real 404 (shared/seoFiles.test.ts).
 */
export function liveReportPaths(): string[] {
  const keys = [...new Set([...LIVE_ANALYSIS_ROUTES, ...Object.keys(LIVE_DASHBOARD_HOLD)])];
  const agencies = [...new Set(keys.map(k => k.split('::')[0]))];
  const pages = [...agencies.map(a => `${LIVE_PATH}/${a}`), ...keys.map(k => { const [a, r] = k.split('::'); return `${LIVE_PATH}/${a}/${r}`; })];
  return pages.flatMap(p => [p, `${p}/`]);
}
