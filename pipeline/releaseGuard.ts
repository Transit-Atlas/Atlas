/**
 * Guards that keep the map (PMTiles) and the agency data (route JSON) paired.
 *
 * A data release is only valid when its tiles and its agency snapshots came
 * out of the same build-pmtiles run, under the tile rules the deployed app
 * expects. Everything here is pure so it can be tested without R2.
 */
import { execFileSync } from 'node:child_process';
import { ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION, type AcceptedReleaseVersions } from '../shared/artifactSchema.js';
import { buildAgencyCatalog } from '../shared/agencyCatalog.js';
import { isBuiltIntoTiles, type TileInclusionAgency } from './pmtilesCoverage.js';
import { releasePrefixOf } from '../shared/rules/paths.js';
import { agencySlugOfFile } from '../shared/agencyReuse.js';

const RELEASE_ID = /^release-[a-z0-9]+$/;

/** Why a pointer's agencyReuse can't be followed, or null. Each holder must be an earlier-looking release id. */
export function agencyReuseError(value: { agencyReuse?: unknown } | null | undefined): string | null {
  const map = value?.agencyReuse;
  if (map === undefined) return null;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return 'agencyReuse is not a slug -> release id map.';
  const bad = Object.entries(map as Record<string, unknown>).filter(([slug, id]) => !slug || typeof id !== 'string' || !RELEASE_ID.test(id));
  if (bad.length) return `agencyReuse names no valid release for ${bad.map(([slug]) => slug || '(empty slug)').join(', ')}.`;
  // CIV-7950: a file may be named on its own, but a route file is always where its agency's entry says.
  const files = Object.keys(map).filter(name => name.endsWith('.json') && (agencySlugOfFile(name) ?? name.slice(0, -5)) === name.slice(0, -5));
  return files.length ? `agencyReuse names files that can't be named on their own: ${files.join(', ')}.` : null;
}

/** CIV-6671: `reuse` with each of these agencies' files taken from where the release `from` has them, whatever it said before. */
export function reuseTakingFrom(reuse: Readonly<Record<string, string>> | undefined, slugs: readonly string[], from: Pick<ReleaseManifest, 'releaseId' | 'agencyReuse'>): Record<string, string> {
  const taken = new Set(slugs), about = (name: string) => taken.has(agencySlugOfFile(name) ?? name);
  return {
    ...Object.fromEntries(Object.entries(reuse ?? {}).filter(([name]) => !about(name))),
    ...Object.fromEntries(slugs.map(slug => [slug, from.releaseId])),
    ...Object.fromEntries(Object.entries(from.agencyReuse ?? {}).filter(([name]) => about(name))),
  };
}

export interface ReleaseManifest {
  releaseId: string;
  generatedAt: string;
  routeArtifactSchemaVersion: number;
  tileRulesVersion: number;
  /** The code that put the release together. Not how old each agency's file is: an agency not rebuilt keeps its older file (CIV-7370). */
  codeVersion?: string;
  /** CIV-7370: how many agencies' files each version of the code built, as published (pipeline/releaseCodeVersions.ts); absent before it. */
  agenciesByCode?: Array<{ commit: string | null; date: string | null; agencies: number }>;
  pmtilesKey: string;
  overviewPmtilesKey: string;
  agencyPrefix: string;
  /** The staged run the release was built from (`atlas/runs/<run id>`), when it had one (CIV-2995: prune-runs keeps it). */
  sourcePrefix?: string;
  /** CIV-6370: slug, or one file's name, -> the release holding that agency's files, or that file (shared/agencyReuse.ts); absent: all in this one. */
  agencyReuse?: Record<string, string>;
  /** CIV-7775: set when the release holds its agencies' timetables (shared/releaseTimetable.ts). */
  agencyTimetables?: number;
}

// CIV-5078: the tile rules fingerprint (what tells a change to bump TILE_RULES_VERSION) hashes what the rules do, not
// their text: pipeline/__tests__/tileRulesBehaviour.ts, pinned in releaseGuard.test.ts.

/** Field written into each release route snapshot and into PMTiles metadata (`name`). */
export const RELEASE_STAMP_FIELD = 'atlasReleaseId';

/** CIV-5026: the builder lives in shared/rules/paths.ts; pipeline code keeps importing it from here. */
export { releasePrefixOf };

export function manifestShapeError(value: Partial<ReleaseManifest> | null | undefined): string | null {
  if (!value) return 'Release manifest is missing.';
  if (!value.releaseId || !/^release-[a-z0-9]+$/.test(value.releaseId)) return 'Release manifest has no valid releaseId.';
  const prefix = releasePrefixOf(value as ReleaseManifest);
  if (value.pmtilesKey !== `${prefix}/atlas.pmtiles`
    || value.overviewPmtilesKey !== `${prefix}/atlas-overview.pmtiles`
    || value.agencyPrefix !== `${prefix}/agencies`) {
    return `Release manifest keys do not all point at ${prefix}.`;
  }
  if (!value.generatedAt || Number.isNaN(Date.parse(value.generatedAt))) return 'Release manifest has no valid generatedAt.';
  const reuseError = agencyReuseError(value);
  if (reuseError) return `Release manifest: ${reuseError}`;
  if (value.routeArtifactSchemaVersion !== ROUTE_ARTIFACT_SCHEMA_VERSION) {
    return `Release was built for route schema ${value.routeArtifactSchemaVersion ?? 'missing'}; this code expects ${ROUTE_ARTIFACT_SCHEMA_VERSION}.`;
  }
  if (value.tileRulesVersion !== TILE_RULES_VERSION) {
    return `Release tiles were built under tile rules ${value.tileRulesVersion ?? 'missing'}; this code uses ${TILE_RULES_VERSION}. Rebuild the release with this code.`;
  }
  return null;
}

export interface PublishEvidence {
  /** Manifest left on disk by build-pmtiles in this checkout. */
  local: Partial<ReleaseManifest> | null;
  /** `${releasePrefix}/manifest.json` as read back from R2 (written last by build-pmtiles). */
  remote: Partial<ReleaseManifest> | null;
  /** The currently public `atlas/release.json`, or null if none exists. */
  current: Partial<ReleaseManifest> | null;
  /** `name` metadata of the uploaded full and overview PMTiles archives. */
  pmtilesName: unknown;
  overviewPmtilesName: unknown;
  /** Release stamp read from a sample of the uploaded agency route snapshots. */
  agencyStamps: Record<string, unknown>;
  /**
   * CIV-6370: the stamp each sampled file must carry when it isn't this release's own (an agency the manifest's
   * agencyReuse takes from an earlier release carries that release's stamp). Sample key -> holder release id.
   */
  agencyStampHolders?: Record<string, string>;
  /** Code version of the checkout running the publish (git SHA), if known. */
  codeVersion?: string;
}

/** Returns why a release must not be published, or null when it is safe. */
export function releasePublishError(evidence: PublishEvidence): string | null {
  const { local } = evidence;
  const shapeError = manifestShapeError(local);
  if (shapeError) return shapeError;
  const manifest = local as ReleaseManifest;

  if (!evidence.remote || JSON.stringify(sortKeys(evidence.remote)) !== JSON.stringify(sortKeys(manifest))) {
    return `Uploaded manifest for ${manifest.releaseId} is missing or differs from the local build; the upload did not finish or the local manifest is left over from another build.`;
  }
  if (manifest.codeVersion && evidence.codeVersion && manifest.codeVersion !== evidence.codeVersion) {
    return `Release ${manifest.releaseId} was built from ${manifest.codeVersion} but publish is running from ${evidence.codeVersion}.`;
  }
  if (evidence.current?.generatedAt && Date.parse(evidence.current.generatedAt) >= Date.parse(manifest.generatedAt)) {
    return `The public release (${evidence.current.releaseId}) is the same age or newer than ${manifest.releaseId}; refusing to roll back.`;
  }
  if (evidence.pmtilesName !== manifest.releaseId || evidence.overviewPmtilesName !== manifest.releaseId) {
    return `Map tiles are not stamped with ${manifest.releaseId} (found ${String(evidence.pmtilesName)} / ${String(evidence.overviewPmtilesName)}); they were not built with this release's agency data.`;
  }
  const sampled = Object.entries(evidence.agencyStamps);
  if (sampled.length === 0) return 'No agency snapshots were checked; refusing to publish blind.';
  const expected = (key: string) => evidence.agencyStampHolders?.[key] ?? manifest.releaseId;
  const mismatched = sampled.filter(([key, stamp]) => stamp !== expected(key));
  if (mismatched.length > 0) {
    return `Agency snapshots not stamped with ${manifest.releaseId} (or the release its agencyReuse names): `
      + `${mismatched.map(([slug, stamp]) => `${slug}=${String(stamp)}${expected(slug) === manifest.releaseId ? '' : ` (expected ${expected(slug)})`}`).join(', ')}.`;
  }
  return null;
}

/**
 * CIV-3988 (#2163): why the live code can't serve a release yet, or null. `health` is the hosted MCP's `/health` answer
 * (its `accepts` field: the releases that code reads; the site deploys from the same commit in the daily deploy).
 * `mcpManifest` is the release's `mcp/manifest.json` as read back, null when missing. Fails closed: an unreadable
 * answer, or an MCP too old to say what it reads, holds the release until the daily deploy brings code that reads it.
 */
export function liveCodePublishError(manifest: ReleaseManifest, health: unknown, mcpManifest: unknown, unreachable: readonly string[] = []): string | null {
  const mcpReleaseId = (mcpManifest as { releaseId?: unknown } | null)?.releaseId;
  if (mcpReleaseId !== manifest.releaseId) {
    return `The Atlas Studio MCP files for ${manifest.releaseId} are not up (mcp/manifest.json ${mcpManifest ? `names ${String(mcpReleaseId)}` : 'is missing'}); `
      + 'the hosted MCP would have nothing to answer from. Rerun the MCP files step (mcp/releaseMcpFiles.ts), then publish.';
  }
  // CIV-4641: no answer at all is not an old build. GitHub's runners got HTTP 403 from mcp.transitatlas.fyi (a Cloudflare
  // block), and the old wording sent two refreshes to a daily deploy that could not help.
  if (health == null && unreachable.length) {
    return `The hosted MCP's /health was unreachable (${unreachable.join('; ')}), so publish can't check the live code reads ${manifest.releaseId}. `
      + 'Fix the address or the block, then publish.';
  }
  const accepts = (health as { accepts?: Partial<AcceptedReleaseVersions> } | null)?.accepts;
  const build = String((health as { build?: unknown } | null)?.build ?? 'an unknown build');
  if (!accepts || typeof accepts.routeArtifactSchemaVersion !== 'number' || !Array.isArray(accepts.tileRulesVersions)) {
    return `The hosted MCP (${build}) did not say which releases it reads, so the live code may refuse ${manifest.releaseId}. `
      + 'Run the daily deploy (vercel-daily-deploy.yml), then publish.';
  }
  if (accepts.routeArtifactSchemaVersion !== manifest.routeArtifactSchemaVersion || !accepts.tileRulesVersions.includes(manifest.tileRulesVersion)) {
    return `The live code (${build}) reads route schema ${accepts.routeArtifactSchemaVersion} and tile rules ${accepts.tileRulesVersions.join(', ')}, `
      + `but ${manifest.releaseId} is route schema ${manifest.routeArtifactSchemaVersion}, tile rules ${manifest.tileRulesVersion}: the map and the MCP would refuse it. `
      + 'Run the daily deploy (vercel-daily-deploy.yml) so code that reads it is live, then publish.';
  }
  return null;
}

/** How many times the publish step asks the hosted MCP's /health before refusing, and how long it waits between asks. */
export const MCP_HEALTH_TRIES = 3;
export const MCP_HEALTH_RETRY_MS = 30_000;

/**
 * The hosted MCP's /health answer, asked up to `tries` times `waitMs` apart while it gives none (null: no answer,
 * an error status or unreadable JSON). One blip at the end of a 2.5-hour refresh held a whole release (run 47890821056).
 * Any answer is returned as is, so an older MCP that answers without `accepts` still refuses at once; if every ask
 * fails it returns null and liveCodePublishError still refuses.
 */
export async function readMcpHealth(
  ask: () => Promise<unknown>,
  tries = MCP_HEALTH_TRIES,
  waitMs = MCP_HEALTH_RETRY_MS,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const health = await ask();
    if (health != null || attempt >= tries) return health ?? null;
    await wait(waitMs);
  }
}

/**
 * CIV-4641: one ask of the hosted MCP's /health, from the first of `origins` that answers (the custom domain, then the
 * Worker's own workers.dev address: the same Worker and build). Cloudflare answers GitHub's runners 403 on the custom
 * domain. `unreachable` collects "<host>: HTTP <status>" (or the error) for each address that gave no answer.
 */
export async function askMcpHealth(
  origins: readonly string[],
  unreachable: string[],
  get: (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }> = url => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) }),
): Promise<unknown> {
  for (const origin of origins) {
    const host = new URL(origin).host;
    try {
      const response = await get(`${origin}/health?${Date.now()}`);
      if (response.ok) return await response.json();
      unreachable.push(`${host}: HTTP ${response.status}`);
    } catch (e) {
      unreachable.push(`${host}: ${(e as Error).message}`);
    }
  }
  return null;
}

/** Slugs in the public browser catalog, the agencies production users can open. */
export function publicCatalogSlugs(agencies: Array<Record<string, unknown>>): string[] {
  return buildAgencyCatalog(agencies, 'public').agencies.map(agency => agency.slug);
}

/**
 * Public agencies build-pmtiles never copies into a release (pmtilesPending, or
 * no refresh marker), so production shows "Couldn't load" for them (#757, #759).
 * Checked offline by check:agency-index; hide them until they are refreshed.
 */
export function publicAgenciesExcludedFromRelease(agencies: Array<Record<string, unknown>>): string[] {
  const publicSlugs = new Set(publicCatalogSlugs(agencies));
  return agencies
    .filter(agency => publicSlugs.has(String(agency.slug)) && !isBuiltIntoTiles(agency as TileInclusionAgency))
    .map(agency => String(agency.slug));
}

/**
 * Public agencies with no route file at all in a release. Only existence
 * counts: an agency that wasn't refreshed this time still has its older file
 * copied into the release and passes.
 */
export function publicAgenciesMissingFromRelease(
  agencies: Array<Record<string, unknown>>,
  hasReleaseFile: (slug: string) => boolean,
): string[] {
  return publicCatalogSlugs(agencies).filter(slug => !hasReleaseFile(slug));
}

export interface ReleaseFileCheckOptions {
  retries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Asks the public bucket for `url`: the answer on 2xx, null on 404. A 429, 5xx or network error is retried with backoff
 * (honouring Retry-After) before it throws, so one throttled request out of hundreds can't abort a publish after the
 * release has already uploaded.
 */
export async function askReleaseFile(url: string, method: 'GET' | 'HEAD', options: ReleaseFileCheckOptions = {}): Promise<Response | null> {
  const { retries = 4, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)) } = options;
  const couldNot = `Could not ${method === 'HEAD' ? 'check' : 'read'} ${url}`;
  for (let attempt = 0; ; attempt++) {
    let failure: string;
    let retryAfterMs: number | null = null;
    try {
      const response = await fetchImpl(url, { method, cache: 'no-store' });
      if (response.status === 404) return null;
      if (response.ok) return response;
      if (response.status !== 429 && response.status < 500) throw new Error(`${couldNot}: HTTP ${response.status}`);
      failure = `HTTP ${response.status}`;
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) retryAfterMs = retryAfter * 1000;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith(couldNot)) throw error;
      failure = error instanceof Error ? error.message : String(error);
    }
    if (attempt >= retries) throw new Error(`${couldNot} after ${retries + 1} attempts: ${failure}`);
    await sleep(retryAfterMs ?? 1000 * 2 ** attempt);
  }
}

/** Whether `url` exists in the public bucket. */
export async function releaseFileExists(url: string, options: ReleaseFileCheckOptions = {}): Promise<boolean> {
  return await askReleaseFile(url, 'HEAD', options) !== null;
}

function sortKeys(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

/** Git commit of the code building or publishing a release, when available. */
export function currentCodeVersion(): string | undefined {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}
