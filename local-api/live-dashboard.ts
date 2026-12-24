/**
 * Local only: the Live route dashboard's data (B1-B4, the `v3` block of the analysis file) and whether it exists.
 * The route card asks this before it shows its "Full analysis" link, so the link never leads to an empty page.
 * Always answers with a status; `reason` is a plain sentence saying what is missing (no Mac commands: CIV-2914).
 */
import { liveFiles } from './liveFiles.js';
import { LIVE_POLLING_ROUTES, liveFollowsRoute, liveShowsFollowedRoute } from '../shared/livePollingConfig.js';
import { LIVE_ARCHIVE_SLUGS } from '../shared/liveAccess.js';
import { liveAgencyName } from './agencyName.js';
import { listedSegmentsFile } from './liveSegmentsFile.js';
import { routeNames } from './routeNames.js';
import { LIVE_DASHBOARD_NOTES, LIVE_DASHBOARD_UNCERTAIN_START, dashboardUnavailable, gapsOnlyV3, heldRouteLine, liveRouteKey, qualityHold, type LiveDashboardResponse, type LiveV3 } from '../shared/liveDashboard.js';

function json(body: LiveDashboardResponse, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const agency = params.get('agency')?.trim();
  const route = params.get('route')?.trim();
  if (!agency || !route) return json({ status: 'unknown_route', reason: 'Give an agency and a route, for example ?agency=ttc&route=505.' }, 400);
  // CIV-3825: whether Live follows the route is the one list's answer (liveFollowsRoute: polled and analysed routes).
  const slugLower = agency.toLowerCase();
  const followed = liveFollowsRoute(slugLower, route);
  const unknown = async () => json({ status: 'unknown_route', reason: `Live has no analysis for ${await liveAgencyName(agency)} route ${route}.` }, 404);
  // An agency Live doesn't record, or a route name no file can have, is unknown without asking the files (CIV-2914: the
  // cloud source needs the read-only keys, so CI and a request for nonsense never reach it).
  if (!followed && (!/^[A-Za-z0-9-]+$/.test(route) || !(LIVE_ARCHIVE_SLUGS.includes(slugLower) || LIVE_POLLING_ROUTES.some(r => r.slug === slugLower)))) return unknown();
  // The cloud's published files, or LIVE_SEGMENTS_DIR when set (CIV-2186).
  const files = liveFiles();
  // Whitelist: a configured live route, or a route whose analysis file is in the folder listing, by its route_id or by the
  // number riders know (CIV-3296, #1993: liveSegmentsFile). Only a name found in the listing reaches the filesystem.
  const listed = await listedSegmentsFile(files, slugLower, route, () => routeNames(slugLower));
  if (!followed && !listed) return unknown();
  // CIV-6088: an analyse-all agency (TTC) follows every timetable route; a name its route file does not have is
  // unknown, while a timetable route with no analysis file yet reads no_analysis below. An unread route file (empty
  // here) decides nothing.
  if (!listed && liveShowsFollowedRoute(slugLower, route)) {
    const names = await routeNames(slugLower);
    if (names.size && ![...names.values()].some(n => n.shortName === route)) return unknown();
  }
  const slug = slugLower;
  const name = route;
  // CIV-6170: a listed file, or a followed timetable route of an analyse-all agency, counts as analysed here, so a
  // route whose file has not been built yet falls through to the read below and its plain missing-analysis answer.
  const unavailable = dashboardUnavailable(slug, name, !!listed || liveShowsFollowedRoute(slugLower, route));
  if (unavailable) return json(unavailable);
  const file = listed ?? `${slug}-${name}-segments.json`;
  // The agency file keys routes as the analysis file does (the feed's route_id where it was found by number).
  const fileRoute = file.slice(slug.length + 1, -'-segments.json'.length);
  try {
    const raw = await files.read(file);
    if (raw == null) throw new Error('no file');
    const data = JSON.parse(raw) as { generatedAt: string; replacementBuses?: boolean; v3?: LiveV3 };
    if (!data.v3 || data.v3.schema !== 3) {
      return json({ status: 'no_analysis', reason: `The analysis file for ${name} is from an older version.` });
    }
    const routeKey = liveRouteKey(slug, name);
    const quality = qualityHold(data.v3, routeKey);
    // CIV-2000: held with what can be trusted (gaps and bunching), which Studio shows; the delay figures never leave this file.
    if (quality) return json({ status: 'held', reason: `${await liveAgencyName(slug)} ${name} is held back: ${quality.charAt(0).toLowerCase()}${quality.slice(1)}`, agency: slug, route: name, generatedAt: data.generatedAt, v3: gapsOnlyV3(data.v3, routeKey), line: heldRouteLine(data.v3, routeKey) ?? undefined });
    const summaryRow = await files.read(`${slug}-agency.json`)
      .then(t => t == null ? null : (JSON.parse(t) as { routes?: Array<{ route: string; shortName?: string; longName?: string | null; titleLabel?: string }> }).routes?.find(r => r.route === fileRoute) ?? null)
      .catch(() => null);
    const routeTitle = summaryRow?.titleLabel ?? null;
    // CIV-6166: the row's own names (its shortName only where it differs from the file's route), for the map card's title rule.
    const routeName = summaryRow ? { shortName: summaryRow.shortName ?? summaryRow.route, longName: summaryRow.longName ?? null } : null;
    return json({
      status: 'ready', agency: slug, route: name, routeTitle, routeName, generatedAt: data.generatedAt,
      replacementBuses: data.replacementBuses === true, v3: data.v3, note: LIVE_DASHBOARD_NOTES[`${slug}::${name}`] ?? null,
      uncertainStart: [...(LIVE_DASHBOARD_UNCERTAIN_START[`${slug}::${name}`] ?? [])],
    });
  } catch {
    return json({ status: 'no_analysis', reason: `Atlas has no analysis for ${name} yet.` });
  }
}

export default { fetch: handler };
