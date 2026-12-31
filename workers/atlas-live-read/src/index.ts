/**
 * CIV-2894 (Ryan, 2026-11-24): the Live page's vehicles from the cloud recorder (CIV-2073 v2 snapshots), so /apps/live
 * needs nothing running on the Mac. One read-only route, /live/vehicles?agency=<slug>, for recorded agencies only: the
 * same reading local-api gives (fromRecorder over shared/liveSource.ts), read only through the atlas-live binding, with
 * CORS for Atlas's own sites and localhost (shared/liveCloud.ts). Nothing here writes anywhere.
 */
import { fromRecorder } from '../../../local-api/live-vehicles';
import liveSegments from '../../../local-api/live-segments';
import liveDashboard from '../../../local-api/live-dashboard';
import liveRecent from '../../../local-api/live-recent';
import liveLateness from '../../../local-api/live-lateness';
import liveAgency from '../../../local-api/live-agency';
import liveGaps from '../../../local-api/live-gaps';
import liveStop from '../../../local-api/live-stop';
import liveGapsNow from '../../../local-api/live-gaps-now';
import liveNetwork from '../../../local-api/live-network';
import liveTripsToday from '../../../local-api/live-trips-today';
import { cloudLiveFiles, setLiveFilesSource } from '../../../local-api/liveFiles';
import { setPublishedFileSource } from '../../../local-api/publishedFiles';
import { liveCloudServes, MAC_ONLY_ANALYSIS_SLUGS, RECORDER_SLUGS } from '../../../shared/liveAccess';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { LIVE_NETWORK_BY_HOUR_PATH, LIVE_NETWORK_COUNT_PATH, liveVehiclesCorsOrigin } from '../../../shared/liveCloud';
import { liveAgencyCoverage } from '../../../shared/liveCore';
import { bucketNowSource, useNowSource } from '../../../mcp/liveNowData';
import { setAgencyNameLookup } from '../../../local-api/agencyName';
import { checkMcpRelease } from '../../../shared/mcpRelease';
import { splitStore, urlReader } from '../../../shared/mcpSplitStore';
import { R2_PUBLIC_URL } from '../../../shared/config';
import { networkCountAnswer } from '../../../shared/liveNetworkCount';
import { networkByHourAnswer, networkHourPlan } from '../../../shared/liveNetworkByHour';
import { LIVE_AGENCY_TIMEZONES } from '../../../shared/livePollingConfig';
import { latestSnapshot } from '../../../shared/liveSource';
import { liveRecorderFeed } from '../../../shared/liveRecorderFeeds';
import { WORKER_HEALTH_PATH, liveReadPath, LIVE_READ_PATH, apiPath } from '../../../shared/rules/paths';
import { LIVE_READ_ANALYSIS_ONLY, LIVE_READ_NOT_RECORDED } from '../../../shared/liveWording';
import { bucketBytes, bucketGet, bucketText } from '../../bucketReaders';
import { withStorageCounts, type StorageCountsEnv } from '../../storageCounts';

// Agency names for the handlers' sentences ("TTC 7 is held back"), from the current release's catalog, the one the MCP
// reads: the Worker has no config/agencies folder. Read once per isolate; a failed read is tried again next time. From the
// bucket itself (CIV-7529): at its public address the bot check could refuse this Worker, and a
// sentence then gave the short id, not the name.
let catalogNames: Promise<Map<string, string>> | null = null;
setAgencyNameLookup(async slug => {
  catalogNames ??= (async () => {
    const get = boundData ? bucketGet(boundData) : fetch;
    const check = await checkMcpRelease(R2_PUBLIC_URL, undefined, get);
    if (check.kind !== 'ready') throw new Error('no release');
    return new Map((await splitStore(urlReader(check.base, undefined, get)).catalog()).map(a => [a.slug, a.name]));
  })().catch(e => { catalogNames = null; throw e; });
  return (await catalogNames).get(slug) ?? null;
});

/** LIVE_ARCHIVE: the recorder (atlas-live). MCP_LIVE: the daily Live analysis files (atlas-mcp-live, studio-live/). Both read only. */
/** BUILD_SHA: the commit the daily deploy shipped (wrangler --var), read back by its parity check (CIV-3658). */
/** ATLAS_DATA (CIV-4013): the public data bucket, read only, for the published route, stops and trips files and the agency names. */
interface Env extends StorageCountsEnv { LIVE_ARCHIVE: R2Bucket; MCP_LIVE: R2Bucket; ATLAS_DATA?: R2Bucket; BUILD_SHA?: string }

/** CIV-2914: the Live card's own reads, served by local-api's handlers so the answers are the same; agency-gated here too. */
const ROUTE_HANDLERS: Record<string, { fetch: (req: Request) => Promise<Response> }> = {
  [liveReadPath('segments')]: liveSegments,
  [liveReadPath('dashboard')]: liveDashboard,
  [liveReadPath('recent')]: liveRecent,
  // CIV-2033: how late one vehicle left its last stop, from the trip-times files the daily Studio Live job writes.
  [liveReadPath('lateness')]: liveLateness,
  [liveReadPath('agency')]: liveAgency,
  [liveReadPath('gaps')]: liveGaps,
  // A stop's next arrivals, read from the agency's own feed; its key (if any) is a Worker secret, read via process.env.
  [liveReadPath('stop')]: liveStop,
  // CIV-5476: every route's gaps between vehicles now, in one answer, for Studio Live's network Frequency view.
  [liveReadPath('gaps-now')]: liveGapsNow,
  // CIV-6170: the network page's lines and figures for a whole agency, in place of every route's own file.
  [liveReadPath('network')]: liveNetwork,
  // CIV-5473: a route's trips made today by hour, for the Live card's sparkline, from the recorder's saved positions.
  [liveReadPath('trips-today')]: liveTripsToday,
};
let boundFiles: R2Bucket | undefined;
let boundData: R2Bucket | undefined;

/** The recorder feed for an agency the network routes serve (recorded and shown on Live), or null. */
const recorderFeedFor = (agency: string) => RECORDER_SLUGS.includes(agency) && liveAgencyCoverage(agency).hasVehicles ? liveRecorderFeed(agency) : null;

/** A handler's response with this request's CORS headers set over its own. */
function withCors(res: Response, cors: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

/**
 * CIV-2939: the latest whole-network vehicle count the recorder saved for an agency (Fleet's "In service now"), from its
 * newest snapshot (LiveSnapshotV2.networkVehicles). Read only. Served for agencies Live shows (CIV-1716, as every route
 * here): Kingston's count is recorded too, but this public reader never serves an analysis-only agency.
 */
export const NETWORK_COUNT_PATH = LIVE_NETWORK_COUNT_PATH;
async function networkCount(bucket: R2Bucket, agency: string, cors: Record<string, string>, nowSec = Math.floor(Date.now() / 1000)): Promise<Response> {
  const feed = recorderFeedFor(agency);
  if (!feed) return json({ error: 'Atlas does not record this agency.' }, 404, cors);
  const cache = { ...cors, 'Cache-Control': 'public, max-age=0, s-maxage=30' };
  const store = bucketBytes(bucket);
  const answer = networkCountAnswer(await latestSnapshot(store, agency, nowSec, feed.paceSec), nowSec);
  return answer ? json(answer, 200, cache) : json({ error: 'The recorder has no recent count for this agency.' }, 404, cache);
}

/**
 * CIV-3763: the agency's whole-network counts each hour of its last complete service day of today's day type, from the
 * recorder's own snapshots (one at half past each hour, read through latestSnapshot): Studio Fleet's chart when a row is
 * hovered. Read only, the same agencies as NETWORK_COUNT_PATH. The day changes once a day, so it is cached at the edge.
 */
export const NETWORK_BY_HOUR_PATH = LIVE_NETWORK_BY_HOUR_PATH;
async function networkByHour(bucket: R2Bucket, agency: string, cors: Record<string, string>, nowSec = Math.floor(Date.now() / 1000)): Promise<Response> {
  const feed = recorderFeedFor(agency);
  const timeZone = LIVE_AGENCY_TIMEZONES[agency];
  if (!feed || !timeZone) return json({ error: 'Atlas does not record this agency.' }, 404, cors);
  const store = bucketBytes(bucket);
  const plan = networkHourPlan(nowSec, timeZone);
  const snaps = await Promise.all(plan.slots.map(s => latestSnapshot(store, agency, s.atSec, feed.paceSec)));
  const body = networkByHourAnswer(agency, plan, snaps);
  const cache = { ...cors, 'Cache-Control': 'public, max-age=300, s-maxage=900' };
  return Object.keys(body.hours).length ? json(body, 200, cache) : json({ error: 'The recorder has no counts for that day.' }, 404, cache);
}

let bound: R2Bucket | undefined;
const json = (body: unknown, status: number, headers: Record<string, string>) => Response.json(body, { status, headers });

/**
 * CIV-5878: the hosted MCP's way in for the one tester link opened for a Mac-only Live agency (Spokane). A named
 * entrypoint is reachable only through a service binding that names it (atlas-mcp's LIVE_READ_MAC), never from the web,
 * so no header or secret decides it. It serves what the public reader serves plus the Mac-only agencies' stop and
 * vehicle reads; the MCP calls it only for a request whose link opens one.
 */
export class MacLiveRead extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> { return counted(request, this.env, true); }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> { return counted(request, env, false); },
};

const counted = (request: Request, env: Env, macOnlyOpen: boolean) => withStorageCounts(env, 'atlas-live-read', own => serve(request, own, macOnlyOpen));

async function serve(request: Request, env: Env, macOnlyOpen: boolean): Promise<Response> {
    const url = new URL(request.url);
    const origin = liveVehiclesCorsOrigin(request.headers.get('Origin'));
    const cors: Record<string, string> = origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    if (url.pathname === WORKER_HEALTH_PATH) return json({ ok: true, build: env.BUILD_SHA ?? null }, 200, { 'Cache-Control': 'no-store' });
    const handler = ROUTE_HANDLERS[url.pathname];
    const counting = url.pathname === NETWORK_COUNT_PATH;
    const byHour = url.pathname === NETWORK_BY_HOUR_PATH;
    if (url.pathname !== liveReadPath('vehicles') && !handler && !counting && !byHour) return json({ error: 'Not found' }, 404, cors);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    if (request.method !== 'GET') return json({ error: 'Not found' }, 404, cors);
    const agency = url.searchParams.get('agency') ?? '';
    if (counting) return networkCount(env.LIVE_ARCHIVE, agency, cors);
    if (byHour) return networkByHour(env.LIVE_ARCHIVE, agency, cors);
    // CIV-2914 (CIV-1716): only agencies Live shows; an analysis-only agency (Kingston) is never served, whatever the files hold.
    const macOnly = macOnlyOpen && MAC_ONLY_ANALYSIS_SLUGS.includes(agency);
    if (!macOnly && !(handler ? liveCloudServes(agency) : liveAgencyCoverage(agency).hasVehicles)) {
      // CIV-4089: an agency on the recorder that Live doesn't show is kept for analysis; say so instead of "no recording".
      return json({ error: RECORDER_SLUGS.includes(agency) ? LIVE_READ_ANALYSIS_ONLY : LIVE_READ_NOT_RECORDED }, 404, cors);
    }
    if (env.LIVE_ARCHIVE !== bound) { bound = env.LIVE_ARCHIVE; useNowSource(bucketNowSource(bound)); }
    if (env.ATLAS_DATA !== boundData) { boundData = env.ATLAS_DATA; const data = boundData; setPublishedFileSource(data ? bucketText(data) : null); }
    if (handler) {
      if (env.MCP_LIVE !== boundFiles) { boundFiles = env.MCP_LIVE; setLiveFilesSource(cloudLiveFiles(bucketText(boundFiles))); }
      // The visitor's address, so the handlers' per-visitor rate limit counts each visitor, not the Worker.
      const ip = request.headers.get('CF-Connecting-IP');
      const res = await handler.fetch(new Request(`http://localhost${apiPath('live-')}${url.pathname.slice(`${LIVE_READ_PATH}/`.length)}${url.search}`, { headers: ip ? { 'x-real-ip': ip } : {} }));
      return withCors(res, cors);
    }
    try {
      const answer = await fromRecorder(agency);
      if (!answer) return json({ error: 'The cloud recording has no recent snapshot for this agency.', reason: 'timeout' }, 502, { ...cors, 'Cache-Control': 'public, max-age=0, s-maxage=5' });
      return withCors(answer, cors);
    } catch (e) {
      console.error(JSON.stringify({ agency, error: e instanceof Error ? e.message : String(e) }));
      return json({ error: 'Something went wrong on our side.' }, 500, cors);
    }
}
