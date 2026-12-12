/**
 * Version for processed route GeoJSON consumed by the frontend and PMTiles build.
 * Bump this when process-core adds or changes a derived route field.
 */
export const ROUTE_ARTIFACT_SCHEMA_VERSION = 2;

export interface RouteArtifactEnvelope {
  type?: string;
  features?: unknown[];
  atlasSchemaVersion?: number;
}

export function routeArtifactSchemaError(
  artifact: RouteArtifactEnvelope,
  source: string,
): string | null {
  if (artifact.atlasSchemaVersion !== ROUTE_ARTIFACT_SCHEMA_VERSION) {
    return `${source} has route artifact schema ${artifact.atlasSchemaVersion ?? 'missing'}; expected ${ROUTE_ARTIFACT_SCHEMA_VERSION}. Reprocess the full catalogue before rebuilding PMTiles.`;
  }
  return null;
}

export function assertRouteArtifactSchema(
  artifact: RouteArtifactEnvelope,
  source: string,
): void {
  const error = routeArtifactSchemaError(artifact, source);
  if (error) throw new Error(error);
}

/**
 * Version of the rules that build-pmtiles bakes into map tiles (worst-direction
 * stamping, period-headway flattening). The browser re-applies the same rules to
 * agency JSON at load time, so tiles built under different rules than the
 * deployed app disagree with the route cards (#601-class drift).
 *
 * Bump this whenever a change to those rules would change a tile property. The
 * app refuses any data release built under a different version and shows no
 * route data until a matching release is published (fail closed). The golden
 * fingerprint test in pipeline/__tests__/releaseGuard.test.ts forces the
 * decision whenever the underlying files change.
 */
export const TILE_RULES_VERSION = 7;

/** Releases published before the stamp existed count as the baseline rules. */
export function releaseTileRulesVersion(release: { tileRulesVersion?: unknown }): number | null {
  if (release.tileRulesVersion === undefined) return 1;
  return typeof release.tileRulesVersion === 'number' ? release.tileRulesVersion : null;
}

/**
 * Tile-rules versions the deployed app accepts from a data release (an
 * unstamped release counts as 1, so it is rejected). Normally this is just
 * TILE_RULES_VERSION. During a rollout, list the outgoing version too so the
 * app keeps drawing the live release until the new one is published, then drop
 * it. Kept as literals on purpose: deriving it from TILE_RULES_VERSION would
 * silently drop the outgoing version the moment the constant is bumped.
 * Anything else fails closed.
 */
// CIV-3892: version 6 (a route direction with under 3 own trips in a period keeps no tier) is live (release-mx9g1u6i,
// 2026-12-04), so 5 is dropped.
// CIV-4408: version 7 (a direction's period coverage is read at its main stretch where that stretch runs steadily through
// the period). 6 stays accepted until the first version-7 release is published, then drop it.
export const ACCEPTED_TILE_RULES_VERSIONS: readonly number[] = [7, 6];

export function isAcceptedTileRulesVersion(release: { tileRulesVersion?: unknown }): boolean {
  const version = releaseTileRulesVersion(release);
  return version !== null && ACCEPTED_TILE_RULES_VERSIONS.includes(version);
}

/**
 * CIV-3988 (#2163): which releases this code reads. The hosted MCP reports it on /health, so publish-data-release can
 * refuse a release the live code (the MCP, and the site deployed from the same commit) would refuse.
 */
export interface AcceptedReleaseVersions { routeArtifactSchemaVersion: number; tileRulesVersions: readonly number[] }
export const ACCEPTED_RELEASE_VERSIONS: AcceptedReleaseVersions = {
  routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
  tileRulesVersions: ACCEPTED_TILE_RULES_VERSIONS,
};

/** The fields of a release pointer (`atlas/release.json`) that decide whether this code can read that release. */
export interface ReleasePointerFields {
  releaseId?: unknown;
  pmtilesKey?: unknown;
  overviewPmtilesKey?: unknown;
  agencyPrefix?: unknown;
  routeArtifactSchemaVersion?: unknown;
  tileRulesVersion?: unknown;
}

/**
 * Whether this code reads a release's agency data the same way its tiles were built (CIV-3019): the one test the app,
 * the hosted MCP and the Live Worker all apply, so none of them answers from a release another refuses.
 */
export function isCompatibleReleasePointer(value: ReleasePointerFields | null | undefined): boolean {
  return !!value
    && !!value.releaseId && !!value.pmtilesKey && !!value.overviewPmtilesKey && !!value.agencyPrefix
    && value.routeArtifactSchemaVersion === ROUTE_ARTIFACT_SCHEMA_VERSION
    && isAcceptedTileRulesVersion(value);
}
