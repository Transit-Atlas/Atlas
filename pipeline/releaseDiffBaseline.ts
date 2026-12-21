/** Release diff gate: reading what is live, to compare against (CIV-4129, split out of releaseDiff.ts). */
import { carriedServiceOf, withCarriedService } from './carriedService.js';
import { type ArtifactSummary, summarizeArtifact } from './releaseDiffSummary.js';
import { RELEASE_POINTER_KEY } from '../shared/rules/paths.js';
import { agencyPrefixFor, type AgencyFilePointer } from '../shared/agencyReuse.js';
import { agencyReuseError } from './releaseGuard.js';

/** Cache a summary reader so each live artifact is fetched and parsed once per run. */
export function cachedSummaryReader(read: (slug: string) => Promise<ArtifactSummary | null>): (slug: string) => Promise<ArtifactSummary | null> {
  const cache = new Map<string, Promise<ArtifactSummary | null>>();
  return slug => {
    let hit = cache.get(slug);
    if (!hit) { hit = read(slug); cache.set(slug, hit); }
    return hit;
  };
}

/**
 * Where a refresh or reprocess finds an agency's live data for its drop and gate checks (CIV-522): the public
 * release first, then the top-level `atlas/<slug>.json` only for agencies the release doesn't have (hidden,
 * staged, newly added). The top-level files are the next build's working set and can hold a failed run's
 * unpublished output, so they must never stand in for what users see. With no readable release pointer, the
 * top-level files are the only baseline there is (as before), and `onNoRelease` is told.
 */
export async function liveBaselinePrefixes(
  get: (key: string) => Promise<string | null>,
  onNoRelease: (reason: string) => void = reason => console.warn(`[release diff] ${reason}; comparing against atlas/<slug>.json.`),
): Promise<string[]> {
  const pointer = await liveBaselinePointer(get, onNoRelease);
  return pointer ? [pointer.agencyPrefix.replace(/\/$/, ''), 'atlas'] : ['atlas'];
}

/**
 * CIV-6370: liveBaselinePrefixes for each agency: the release folder that holds it (the pointer's agencyReuse, else its
 * own agencyPrefix), then `atlas`.
 */
export async function liveBaselinePrefixesBySlug(
  get: (key: string) => Promise<string | null>,
  onNoRelease?: (reason: string) => void,
): Promise<(slug: string) => string[]> {
  const pointer = await liveBaselinePointer(get, onNoRelease);
  return slug => (pointer ? [agencyPrefixFor(pointer, slug), 'atlas'] : ['atlas']);
}

async function liveBaselinePointer(
  get: (key: string) => Promise<string | null>,
  onNoRelease: (reason: string) => void = reason => console.warn(`[release diff] ${reason}; comparing against atlas/<slug>.json.`),
): Promise<AgencyFilePointer | null> {
  let raw: string | null;
  try {
    raw = await get(RELEASE_POINTER_KEY);
  } catch (error) {
    onNoRelease(`atlas/release.json could not be read (${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
  if (!raw) {
    onNoRelease('no atlas/release.json');
    return null;
  }
  let pointer: Partial<AgencyFilePointer> | null;
  try {
    pointer = JSON.parse(raw) as Partial<AgencyFilePointer> | null;
  } catch {
    pointer = null;
  }
  const prefix = pointer?.agencyPrefix;
  if (typeof prefix !== 'string' || !prefix.trim() || prefix.replace(/\/$/, '') === 'atlas') {
    onNoRelease('atlas/release.json has no release agency prefix');
    return null;
  }
  if (agencyReuseError(pointer)) {
    onNoRelease(`atlas/release.json: ${agencyReuseError(pointer)}`);
    return null;
  }
  return { releaseId: String(pointer!.releaseId ?? ''), agencyPrefix: prefix, agencyReuse: pointer!.agencyReuse };
}

/** A cached live-summary reader over the public release first (liveBaselinePrefixesBySlug), resolving the pointer once. */
export function releaseBaselineReader(get: (key: string) => Promise<string | null>): (slug: string) => Promise<ArtifactSummary | null> {
  let prefixes: Promise<(slug: string) => string[]> | null = null;
  return cachedSummaryReader(async slug => {
    prefixes ??= liveBaselinePrefixesBySlug(get);
    return readLiveSummary(slug, get, (await prefixes)(slug));
  });
}

/**
 * Read an agency's live route and stops artifacts with `get` (an R2 or public
 * HTTP getter) under each prefix in turn (e.g. the public release first, then
 * `atlas` for agencies not in the release, such as hidden ones).
 */
export async function readLiveSummary(
  slug: string,
  get: (key: string) => Promise<string | null>,
  prefixes: string[] = ['atlas'],
): Promise<ArtifactSummary | null> {
  for (const prefix of prefixes) {
    const geojson = await get(`${prefix}/${slug}.json`);
    if (geojson) return summarizeArtifact(geojson, await get(`${prefix}/${slug}-stops.json`), slug);
  }
  return null;
}

/** GET a key from the public bucket; null on 404. */
export function publicBucketGetter(baseUrl: string, retries = 4): (key: string) => Promise<string | null> {
  const base = baseUrl.replace(/\/$/, '');
  return async key => {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch(`${base}/${key}`, { cache: 'no-store' });
        if (response.status === 404) return null;
        if (response.ok) return await response.text();
        if (attempt >= retries) throw new Error(`HTTP ${response.status}`);
      } catch (error) {
        if (attempt >= retries) throw new Error(`Could not read ${key}: ${error instanceof Error ? error.message : String(error)}`);
      }
      await new Promise(r => setTimeout(r, 1000 * 2 ** attempt));
    }
  };
}

/**
 * CIV-6050: an agency's route file with the lines live has out for a holiday or a break carried on, for the scripts that upload
 * one outside the refresh and the rebuild.
 */
export async function withCarriedFromLive(readLive: (slug: string) => Promise<ArtifactSummary | null>, slug: string, geojson: string, stopsJson: string): Promise<string> {
  return withCarriedService(geojson, carriedServiceOf(await readLive(slug), summarizeArtifact(geojson, stopsJson, slug)));
}

// ── Overrides ──────────────────────────────────────────────────────────────

