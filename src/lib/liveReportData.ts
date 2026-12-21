import { ATLAS_MODE, R2_PUBLIC_URL } from '../../shared/config';
import { liveTabTitle } from '../../shared/liveLinkPreview';
import { liveCloudUrl } from '../../shared/liveCloud';
import { seoTitlePrefix } from '../../shared/seo';
import { cleanRouteShortName, routeLabels } from '../../shared/format';

/**
 * Where the Live report pages read their data. Dev: the cloud reader atlas-live-read (CIV-2914; nothing runs on the Mac). Production and
 * beta builds: the published analysis JSON on R2 (scripts/live/live-publish.ts writes atlas/live/<agency>/<route>.json and
 * agency.json), so the pages work without any Live endpoint deployed.
 */
const fromR2 = !import.meta.env.DEV;

export function liveDashboardDataUrl(agency: string, route: string): string {
  return fromR2
    ? `${R2_PUBLIC_URL}/atlas/live/${encodeURIComponent(agency)}/${encodeURIComponent(route)}.json`
    : liveCloudUrl('dashboard', { agency, route });
}

export function liveAgencyDataUrl(agency: string): string {
  return fromR2 ? `${R2_PUBLIC_URL}/atlas/live/${encodeURIComponent(agency)}/agency.json` : liveCloudUrl('agency', { agency });
}

/** What the report pages say outside dev when their data fails to load (wording approved by Ryan, 2026-10-16). */
export const LIVE_REPORT_UNAVAILABLE = "This report isn’t available right now.";

/** Setup instructions ("npm run live", "npm run live:analyze") are for dev only; outside dev the approved line stands in. */
export const devOnly = (devText: string): string => (fromR2 ? LIVE_REPORT_UNAVAILABLE : devText);

/** The developer command that rebuilds the analysis files. Shown only to developers (DevHint, the console), never in reader text. */
export const ANALYZE_DEV_HINT = 'npm run live:analyze';

/**
 * A Live report page's tab title: the shared tab format (liveTabTitle, CIV-1796) with the build's tag in front, as every
 * other page's title has it ("[Internal] Live: 504 King | Atlas" locally, no tag on public).
 */
export const liveReportTitle = (name: string, route = false) => `${seoTitlePrefix(ATLAS_MODE)}${liveTabTitle(name, route)}`;

/**
 * The per-stop gaps file for the gaps-through-the-day chart: the cloud reader in dev; null on deployed builds, because
 * scripts/live/live-publish.ts publishes no gaps file, so asking R2 only logged a 404 on every route page (#1475). When the
 * publish uploads `<route>-gaps.json`, return its R2 URL here again.
 */
export function liveGapsDataUrl(agency: string, route: string): string | null {
  return fromR2 ? null : liveCloudUrl('gaps', { agency, route });
}

/**
 * R2 answers a missing file with an error page, not JSON: read that as "no such route", the API's own answer. The cloud
 * reader answers 404 with only an error (LIVE_READ_NOT_RECORDED or, for an analysis-only agency, LIVE_READ_ANALYSIS_ONLY): the same (#1922: Studio Live for
 * Kingston and the MBTA was an empty box).
 */
export const liveDataMissing = (r: Response) => r.status === 404 || (fromR2 && !r.ok);

/**
 * A Live page's route title in parts, for RouteTitleName (CIV-1128), through routeLabels (shared/format.ts) like every
 * other surface: the analysis title ("510 Spadina", "2 Barton", "Church") parsed once into its short and long parts. */
export function liveRouteTitleLabel(title: string, route: string, /** CIV-6166: the route's own names, when the file has them; then nothing is parsed. */ name?: { shortName: string; longName: string | null } | null) {
  if (name) return routeLabels(name);
  const clean = cleanRouteShortName(route), first = title.split(' ', 1)[0], lead = first === route || first === clean;
  // Some routes are addressed by a feed id, not their number (Hamilton's 5780 is its 02): the title's first word is then the short name.
  const idShort = /^\d{4,}$/.test(route) && /^\d/.test(first) ? first : '';
  return routeLabels({ shortName: lead ? route : idShort || (/^[A-Za-z]+$/.test(clean) ? route : ''), longName: lead || idShort ? title.slice(first.length).trim() || null : title });
}

/** CIV-6166: a ready Live report's route title in parts, the one value its heading and its tab title both read; null without a title. */
export function liveReportRouteLabel(data: { routeTitle?: string | null; routeName?: { shortName: string; longName: string | null } | null }, route: string) {
  return data.routeTitle ? liveRouteTitleLabel(data.routeTitle, route, data.routeName) : null;
}
