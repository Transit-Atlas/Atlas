/** Shared in-memory cache for agency route GeoJSON. */
import { idbGet, idbSet, idbPruneStale } from './idbCache';
import { STRETCHES_SUFFIX } from '../../shared/rules/paths';
import { BETA_R2_PUBLIC_URL, FEATURES, getAgencyArtifactUrls, R2_PUBLIC_URL } from '../../shared/config';
import { applyAgencySections, type AgencySections } from '../../shared/agencySections';
import { emptyAgencyStopEdges, type AgencyStopEdges } from '../../shared/stopEdges';
import { withVersionParam } from './versionedUrl';
import { CACHE_BUILD } from '../../shared/cacheBuild';
import { clearOnDemandWaits } from '../../shared/onDemandRoute';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { type DataRelease, dataReleaseAgencyDayUrl, dataReleaseAgencyUrl, NoVerifiedDataReleaseError, releaseHasAgencyDayFiles, resolveDataRelease, verifiedReleaseRequired } from './dataRelease';
import { joinAgencyDays, splitAgencyDays } from '../../shared/agencyDayFiles';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { reportLoadFailure } from './errorReports';
import { agencyInPublicRelease, type ShowsEntry } from '../../shared/agencyShows';

/** A hung agency download must fail (and be retried) rather than hold the load queue forever. */
export const AGENCY_FETCH_TIMEOUT_MS = 60_000;
export const agencyFetchSignal = (): AbortSignal | undefined =>
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(AGENCY_FETCH_TIMEOUT_MS) : undefined;

/** The agency's route file is not in the data (HTTP 404), as opposed to a load that failed. */
export class AgencyFileNotFoundError extends Error {
  constructor(key: string) {
    super(`${key} geo 404`);
    this.name = 'AgencyFileNotFoundError';
  }
}

export interface AgencyGeoSource extends ShowsEntry {
  slug: string;
  name: string;
  url: string;
  corridorsUrl?: string;
  previewOnly?: boolean;
  /** A boundary-only service: no route files anywhere. */
  onDemandOnly?: boolean;
}

/** What says whether a release holds an agency's files. */
type AgencyReleaseSource = Pick<AgencyGeoSource, 'slug' | 'previewOnly' | 'onDemandOnly' | 'shows' | 'staged'>;

/**
 * CIV-5958 (#1855): whether reading the agency's files from `release` can find them. A hidden agency isn't in the public
 * release and an on-demand-only one has no route files, so asking is a 404; a beta-only agency reads the beta bucket's own
 * files, and with no release the unversioned files are read as before.
 */
export function releaseHoldsAgency(release: DataRelease | null, agency: AgencyReleaseSource): boolean {
  if (agency.onDemandOnly) return false;
  return !release || !!agency.previewOnly || agencyInPublicRelease(agency);
}

/**
 * Bundle-local weekly fallback — used only when R2 data-version.json is unreachable.
 * Prefer resolveAgencyDataVersion() for actual cache keys after a publish.
 */
export function agencyGeoWeekVersion(): string {
  const d = new Date();
  const thu = new Date(d);
  thu.setDate(d.getDate() - d.getDay() + 4);
  const yearStart = new Date(thu.getFullYear(), 0, 1);
  const week = Math.ceil(((thu.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${thu.getFullYear()}${String(week).padStart(2, '0')}-${CACHE_BUILD}`;
}

let resolvedDataVer: string | null = null;
let dataVerPromise: Promise<string> | null = null;

/** Live data stamp from R2, with a bundle-local fallback when unavailable. */
export async function resolveAgencyDataVersion(): Promise<string> {
  if (resolvedDataVer) return resolvedDataVer;
  if (!dataVerPromise) {
    dataVerPromise = (async () => {
      try {
        const response = await fetch(`${R2_PUBLIC_URL}/atlas/data-version.json`, { cache: 'no-store' });
        if (response.ok) {
          const payload = await response.json() as { v?: string };
          if (payload?.v != null && String(payload.v).length > 0) {
            resolvedDataVer = String(payload.v);
            return resolvedDataVer;
          }
        }
      } catch {
        // Fall back to the bundle-local version below.
      }
      resolvedDataVer = agencyGeoWeekVersion();
      return resolvedDataVer;
    })();
  }
  return dataVerPromise;
}

export function currentAgencyDataVersion(): string {
  return resolvedDataVer ?? agencyGeoWeekVersion();
}

// LRU cache: Map preserves insertion order; delete+re-insert on access moves to front.
const LRU_MAX = 15;

function lruGet<V>(cache: Map<string, V>, key: string): V | undefined {
  const val = cache.get(key);
  if (val !== undefined) {
    cache.delete(key);
    cache.set(key, val);
  }
  return val;
}

function lruSet<V>(cache: Map<string, V>, key: string, val: V): void {
  cache.delete(key);
  cache.set(key, val);
  if (cache.size > LRU_MAX) {
    cache.delete(cache.keys().next().value!);
  }
}

const cache = new Map<string, GeoJSON.FeatureCollection>();
const inflight = new Map<string, Promise<GeoJSON.FeatureCollection>>();

// A hung/crashed worker (fails to boot, CSP-blocked, module error outside its own
// try/catch) must not leave a request pending forever with nothing to reject it.
const WORKER_REQUEST_TIMEOUT_MS = 20_000;
/** Once the worker says it has started on a file, that file's own time limit counts, and then the worker's time to work through it. */
const WORKER_READING_TIMEOUT_MS = AGENCY_FETCH_TIMEOUT_MS + WORKER_REQUEST_TIMEOUT_MS;

let worker: Worker | null = null;
/** Collections the worker already normalized (CIV-4935), so the main thread doesn't do it a second time. */
const normalizedByWorker = new WeakSet<GeoJSON.FeatureCollection>();
/** Agencies part-way through arriving from the worker in parts. */
const partial = new Map<string, { data: GeoJSON.FeatureCollection; received: number }>();
const pendingRequests = new Map<
  string,
  { resolve: (data: GeoJSON.FeatureCollection) => void; reject: (err: any) => void; reading: () => void }
>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('./geoWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent) => {
      const { slug, key: sentKey, reading, success, data, error, status, normalized, part = 0, parts = 1, features } = e.data;
      const key: string = sentKey ?? slug;
      const req = pendingRequests.get(key);
      if (!req) return;
      if (reading) { req.reading(); return; }
      if (success && parts > 1) {
        // CIV-4935: a big agency arrives in parts (geoWorker.ts); resolve once the last one is in.
        if (part === 0) {
          partial.set(key, { data, received: 1 });
          if (normalized) normalizedByWorker.add(data);
        } else {
          const got = partial.get(key);
          if (!got) return;
          for (const f of features) got.data.features.push(f);
          got.received++;
        }
        const got = partial.get(key);
        if (!got || got.received < parts) return;
        partial.delete(key);
        pendingRequests.delete(key);
        req.resolve(got.data);
        return;
      }
      pendingRequests.delete(key);
      partial.delete(key);
      if (success) {
        if (normalized) normalizedByWorker.add(data);
        req.resolve(data);
      } else {
        req.reject(status === 404 ? new AgencyFileNotFoundError(sentKey ? slug : key) : new Error(error));
      }
    };
    worker.onerror = (e: ErrorEvent) => {
      const err = new Error(e.message || 'Agency data worker crashed');
      for (const req of pendingRequests.values()) req.reject(err);
      pendingRequests.clear();
      partial.clear();
      // Force a fresh worker on the next request rather than reusing a dead one.
      worker = null;
    };
  }
  return worker;
}

/** Registers a pending worker request with a timeout so a hung worker can't stall it forever. */
function registerPendingRequest(
  key: string,
  resolve: (data: GeoJSON.FeatureCollection) => void,
  reject: (err: any) => void,
): void {
  const giveUp = () => {
    if (pendingRequests.delete(key)) {
      reject(new Error(`${key} worker request timed out`));
    }
  };
  let timeoutId = setTimeout(giveUp, WORKER_REQUEST_TIMEOUT_MS);
  pendingRequests.set(key, {
    resolve: (data) => { clearTimeout(timeoutId); resolve(data); },
    reject: (err) => { clearTimeout(timeoutId); reject(err); },
    // A slow connection's download is not a hung worker: given up on at 20 seconds, the TTC's routes were asked for again and could fail for good.
    reading: () => { clearTimeout(timeoutId); timeoutId = setTimeout(giveUp, WORKER_READING_TIMEOUT_MS); },
  });
}

let _pruned = false;
function pruneOnce(dataVer: string) {
  if (_pruned) return;
  _pruned = true;
  idbPruneStale(dataVer);
}

/** Apply route-level safeguards to already-published GeoJSON on the client. */
function normalizeAgencyFeatures(data: GeoJSON.FeatureCollection): void {
  // Same inputs the PMTiles build uses, so the in-memory filter matches the map filter.
  normalizeRouteFilterFeatures(
    data.features as Array<{ properties: Record<string, unknown> }>,
  );
}

/**
 * CIV-321 (beta): put the agency's sections file back on its route features, so the section colours
 * have their per-period values and full lines. Only called when FEATURES.segmentColours is on, so the
 * public build never requests the file. Best effort: a missing or mismatched file leaves the features
 * as they are (the colours fall back to the route-level values).
 */
const sectionsApplied = new WeakSet<GeoJSON.FeatureCollection>();
export async function attachAgencySections(data: GeoJSON.FeatureCollection, sections: Promise<AgencySections | null>): Promise<GeoJSON.FeatureCollection> {
  if (sectionsApplied.has(data)) return data;
  sectionsApplied.add(data);
  const read = await sections;
  if (read) {
    try {
      data.features = applyAgencySections(data.features, read);
      // CIV-8259: the sections file holds the stretches' saved waits, so an on-demand route's go again.
      clearOnDemandWaits(data.features);
    }
    catch { /* a damaged sections file: the routes stay as they came, on route-level colours */ }
  }
  return data;
}

/**
 * The agency's sections file, or null when it can't be read (the colours then fall back to route-level values).
 * CIV-7722: asked for together with the routes, not after them. The routes wait for it (CIV-7546), so asking late kept the
 * agency card on "No routes loaded yet" for that much longer.
 */
export async function readAgencySections(sectionsUrl: string, dataVer: string): Promise<AgencySections | null> {
  try {
    const r = await fetch(withVersionParam(sectionsUrl, dataVer), { cache: 'default', signal: agencyFetchSignal() });
    return r.ok ? await r.json() as AgencySections : null;
  } catch { return null; }
}

/**
 * CIV-4437: an agency's per-stop edges file (shared/stopEdges.ts), fetched the first time one of its stop cards opens and
 * kept for the session. Null when it can't be read (a failed fetch, a server error): the card then reads the rows' own times.
 * A failure is not kept, so the next card tries again. An agency with no file (404) is kept as an empty one, read as built before the
 * hours, so it isn't asked for on every card (CIV-7449).
 */
const stopEdgesCache = new Map<string, Promise<AgencyStopEdges | null>>();
export function fetchAgencyStopEdges(agency: Pick<AgencyGeoSource, 'slug' | 'previewOnly'>): Promise<AgencyStopEdges | null> {
  let pending = stopEdgesCache.get(agency.slug);
  if (!pending) {
    pending = (async () => {
      const release = await resolveDataRelease(agency.previewOnly ? BETA_R2_PUBLIC_URL : R2_PUBLIC_URL);
      const url = release
        ? dataReleaseAgencyUrl(release, agency.slug, agency.previewOnly, '-stop-edges')
        : getAgencyArtifactUrls(agency.slug, { previewOnly: agency.previewOnly }).stopEdgesUrl;
      const r = await fetch(withVersionParam(url, release?.releaseId ?? await resolveAgencyDataVersion()), { cache: 'default', signal: agencyFetchSignal() });
      if (r.status === 404) return emptyAgencyStopEdges();
      if (!r.ok) throw new Error(`stop edges: ${r.status}`);
      const file = await r.json() as AgencyStopEdges;
      return file && file.version === 1 && file.edges ? file : null;
    })().catch(() => { stopEdgesCache.delete(agency.slug); return null; });
    stopEdgesCache.set(agency.slug, pending);
  }
  return pending;
}

/**
 * CIV-1092: an agency's shared-stretch lines (`<slug>-stretches.json`, every day type), read from the release like the stop
 * edges. An empty list when the file can't be read: the switch then draws nothing for that agency.
 */
const stretchesCache = new Map<string, Promise<GeoJSON.Feature[]>>();
export function fetchAgencyStretches(agency: AgencyReleaseSource): Promise<GeoJSON.Feature[]> {
  let pending = stretchesCache.get(agency.slug);
  if (!pending) {
    // Kept for the session, so the switch's check and the layer share one request; a failed fetch is not kept.
    pending = readAgencyStretches(agency).catch(() => { stretchesCache.delete(agency.slug); return []; });
    stretchesCache.set(agency.slug, pending);
  }
  return pending;
}
async function readAgencyStretches(agency: AgencyReleaseSource): Promise<GeoJSON.Feature[]> {
  const release = await resolveDataRelease(agency.previewOnly ? BETA_R2_PUBLIC_URL : R2_PUBLIC_URL);
  if (!releaseHoldsAgency(release, agency)) return [];
  const url = release
    ? dataReleaseAgencyUrl(release, agency.slug, agency.previewOnly, STRETCHES_SUFFIX)
    : getAgencyArtifactUrls(agency.slug, { previewOnly: agency.previewOnly }).stretchesUrl;
  const r = await fetch(withVersionParam(url, release?.releaseId ?? await resolveAgencyDataVersion()), { cache: 'default', signal: agencyFetchSignal() });
  if (!r.ok) return [];
  const file = await r.json() as GeoJSON.FeatureCollection | null;
  return file && Array.isArray(file.features) ? file.features : [];
}

export function getCachedAgencyGeo(slug: string): GeoJSON.FeatureCollection | undefined {
  return lruGet(cache, slug);
}

/** Fetch agency GeoJSON, reusing memory cache and in-flight requests. */
export async function fetchAgencyGeo(agency: AgencyGeoSource): Promise<GeoJSON.FeatureCollection> {
  const arts = getAgencyArtifactUrls(agency.slug, { previewOnly: agency.previewOnly });
  const releaseBase = agency.previewOnly ? BETA_R2_PUBLIC_URL : R2_PUBLIC_URL;
  const release = await resolveDataRelease(releaseBase);
  // Beta-only agencies live in a bucket that has no release pointer yet.
  if (!release && !agency.previewOnly && verifiedReleaseRequired()) throw new NoVerifiedDataReleaseError();
  // The same answer a 404 gives, without asking (CIV-5958).
  if (!releaseHoldsAgency(release, agency)) throw new AgencyFileNotFoundError(agency.slug);
  const fetchUrl = release
    ? dataReleaseAgencyUrl(release, agency.slug, agency.previewOnly)
    : agency.url || arts.url;
  const dataVer = release?.releaseId ?? await resolveAgencyDataVersion();
  pruneOnce(dataVer);

  const hit = lruGet(cache, agency.slug);
  if (hit) return hit;

  let pending = inflight.get(agency.slug);
  if (!pending) {
    const sections = FEATURES.segmentColours
      ? readAgencySections(release ? dataReleaseAgencyUrl(release, agency.slug, agency.previewOnly, '-sections') : arts.sectionsUrl, dataVer)
      : null;
    const w = getWorker();

    if (w) {
      pending = new Promise<GeoJSON.FeatureCollection>((resolve, reject) => {
        registerPendingRequest(
          agency.slug,
          (data) => {
            if (!normalizedByWorker.has(data)) normalizeAgencyFeatures(data);
            resolve(data);
          },
          reject,
        );
        w.postMessage({
          type: 'geo',
          slug: agency.slug,
          url: fetchUrl,
          name: agency.name,
          weekVer: dataVer,
        });
      });
    } else {
      const idbKey = `${agency.slug}-${dataVer}`;
      pending = idbGet<GeoJSON.FeatureCollection>(idbKey).then(async cached => {
        if (cached) {
          normalizeAgencyFeatures(cached);
          return cached;
        }
        const r = await fetch(withVersionParam(fetchUrl, dataVer), { cache: 'default', signal: agencyFetchSignal() });
        if (!r.ok) throw r.status === 404 ? new AgencyFileNotFoundError(agency.slug) : new Error(`${agency.slug} geo ${r.status}`);
        const data = await r.json() as GeoJSON.FeatureCollection;
        for (const f of data.features) {
          const p = f.properties as Record<string, unknown> | null;
          if (p) p.agencyName = agency.name;
        }
        normalizeAgencyFeatures(data);
        idbSet(idbKey, data);
        return data;
      }).catch(err => {
        // CIV-5466: an agency's route file the visitor asked for didn't load; an aborted request (a new view) isn't a failure.
        if ((err as Error)?.name !== 'AbortError') reportLoadFailure('data');
        throw err;
      });
    }

    if (sections) pending = pending.then(data => attachAgencySections(data, sections));
    // CIV-7546: kept only once its sections are on it. A reader that came between the two got the routes without them, and
    // the map kept each route's one colour where its parts differ, since the sections were added to data it had already read.
    pending = pending.then(data => {
      lruSet(cache, agency.slug, data);
      return data;
    }).finally(() => inflight.delete(agency.slug));
    inflight.set(agency.slug, pending);
  }

  return pending;
}

/** CIV-5061: an agency's route data holding only one day's routes (with all its stops), by the day it holds. */
const dayOnly = new WeakMap<GeoJSON.FeatureCollection, DayType>();
const dayCache = new Map<string, GeoJSON.FeatureCollection>();

/** The day a collection holds alone, or null for an agency's whole route data. */
export const agencyGeoDayOnly = (data: GeoJSON.FeatureCollection): DayType | null => dayOnly.get(data) ?? null;

/**
 * Asks the worker for some of an agency's day files; resolves with what it read, normalized.
 */
function fetchDayParts(agency: AgencyGeoSource, key: string, parts: Array<[string, string]>, release: DataRelease): Promise<GeoJSON.FeatureCollection> | null {
  const w = getWorker();
  if (!w) return null;
  const dataVer = release.releaseId;
  return new Promise<GeoJSON.FeatureCollection>((resolve, reject) => {
    registerPendingRequest(key, data => {
      if (!normalizedByWorker.has(data)) normalizeAgencyFeatures(data);
      resolve(data);
    }, reject);
    w.postMessage({ type: 'geo-days', slug: agency.slug, key, name: agency.name, weekVer: dataVer, parts });
  });
}

/** The beta's section colours for routes read from day files, as fetchAgencyGeo reads them for the whole file (CIV-7673). Null where they're off. */
const readDaySections = (agency: AgencyGeoSource, release: DataRelease) =>
  FEATURES.segmentColours ? readAgencySections(dataReleaseAgencyUrl(release, agency.slug, false, '-sections'), release.releaseId) : null;
const withDaySections = (data: GeoJSON.FeatureCollection, sections: Promise<AgencySections | null> | null) =>
  sections ? attachAgencySections(data, sections) : data;

/** The release to read an agency's day files from, or null when it has none (or the agency is read another way). */
async function dayFilesRelease(agency: AgencyGeoSource) {
  // Beta-only agencies have no release.
  if (agency.previewOnly) return null;
  const release = await resolveDataRelease(R2_PUBLIC_URL);
  return releaseHasAgencyDayFiles(release) && releaseHoldsAgency(release, agency) ? release : null;
}

/**
 * CIV-5061: an agency's route data for the first view: its stops and one day's routes, about a third of the whole file.
 * The whole data when it is already here, or when the release has no day files (the whole file is read as before).
 * fetchAgencyGeoOtherDays brings the other two days.
 */
export async function fetchAgencyGeoForDay(agency: AgencyGeoSource, day: DayType): Promise<GeoJSON.FeatureCollection> {
  const whole = lruGet(cache, agency.slug);
  if (whole) return whole;
  const release = await dayFilesRelease(agency);
  if (!release) return fetchAgencyGeo(agency);
  // CIV-7546: the whole data is on its way (a link to the agency reads it whole) and holds this day too. Reading the day's files beside it
  // downloaded those routes twice, and in a release whose sections file can't be matched to one day it drew them in their one route colour.
  const coming = lruGet(cache, agency.slug) ?? inflight.get(agency.slug);
  if (coming) return coming;
  const held = dayCache.get(agency.slug);
  if (held && dayOnly.get(held) === day) return held;
  const key = `${agency.slug}@${day}`;
  let pending = inflight.get(key);
  if (!pending) {
    const read = fetchDayParts(agency, key, [
      [dataReleaseAgencyDayUrl(release, agency.slug, 'shared'), 'shared'],
      [dataReleaseAgencyDayUrl(release, agency.slug, day), day.toLowerCase()],
    ], release);
    if (!read) return fetchAgencyGeo(agency);
    const sections = readDaySections(agency, release);
    pending = read.then(data => withDaySections(data, sections)).then(data => {
      dayOnly.set(data, day);
      dayCache.set(agency.slug, data);
      return data;
    }).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

/**
 * CIV-5061: the agency's whole route data, given the one day already read: the other two day files joined to it in the
 * whole file's order. The whole file when no day is held.
 */
export async function fetchAgencyGeoOtherDays(agency: AgencyGeoSource): Promise<GeoJSON.FeatureCollection> {
  const whole = lruGet(cache, agency.slug);
  if (whole) return whole;
  const held = dayCache.get(agency.slug);
  const day = held ? dayOnly.get(held) : undefined;
  const release = held && day ? await dayFilesRelease(agency) : null;
  if (!held || !day || !release) return fetchAgencyGeo(agency);
  const key = `${agency.slug}@others`;
  let pending = inflight.get(key);
  if (!pending) {
    const others = DAY_TYPES.filter(d => d !== day);
    const read = fetchDayParts(agency, key, others.map(d => [dataReleaseAgencyDayUrl(release, agency.slug, d), d.toLowerCase()]), release);
    if (!read) return fetchAgencyGeo(agency);
    const sections = readDaySections(agency, release);
    pending = read.then(rest => {
      const { shared, days } = splitAgencyDays(held as unknown as Parameters<typeof splitAgencyDays>[0]);
      return withDaySections(joinAgencyDays(shared, [days[day], rest as never]) as unknown as GeoJSON.FeatureCollection, sections);
    }).then(data => {
      lruSet(cache, agency.slug, data);
      dayCache.delete(agency.slug);
      return data;
    }).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

/** @internal test helper */
export function clearAgencyGeoCache(): void {
  cache.clear();
  dayCache.clear();
  inflight.clear();
  pendingRequests.clear();
  resolvedDataVer = null;
  dataVerPromise = null;
  _pruned = false;
  if (worker) {
    worker.terminate();
    worker = null;
  }
}
