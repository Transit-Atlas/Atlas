/**
 * CIV-6370, CIV-7610: everything that can refuse a release, checked on the files as built, before the first one is uploaded.
 *
 * The publish step used to be the first to ask, after about 51,000 files had gone up: three releases on December 21 and 22,
 * 2026 were refused there and their uploads were never used. publish-data-release.ts still asks everything again on the
 * uploaded files, because the live release or the live code may have changed since.
 */
import fs from 'node:fs';
import path from 'node:path';
import { R2_PUBLIC_URL } from '../shared/config.js';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters.js';
import { MCP_WORKERS_DEV_ORIGIN, RELEASE_POINTER_KEY, STRETCHES_SUFFIX } from '../shared/rules/paths.js';
import { isBuiltIntoTiles, type TileInclusionAgency } from './pmtilesCoverage.js';
import { gateOverridesForRun, publicBucketGetter, unknownOverrideSlugs } from './releaseDiff.js';
import { runReleaseGate } from './releaseGateRun.js';
import {
  askMcpHealth,
  liveCodePublishError,
  manifestShapeError,
  MCP_HEALTH_RETRY_MS,
  publicAgenciesMissingFromRelease,
  readMcpHealth,
  type ReleaseManifest,
} from './releaseGuard.js';

/** The publish refusal that the next daily deploy settles by itself (publish-pending-release.yml): that release must be uploaded. */
export const WAITS_FOR_DEPLOY = 'Run the daily deploy (vercel-daily-deploy.yml)';

export interface PreflightInput {
  manifest: ReleaseManifest;
  /** The build's folder of agency files, named as they will be under agencies/. */
  agencyDir: string;
  /** The command's own arguments: --allow and --allow-drop, as publish-data-release takes them. */
  argv: string[];
  indexAgencies: Array<Record<string, unknown>>;
}

/** Throws, saying why, when publish-data-release would refuse this release. Uploads nothing. */
export async function releasePreflight({ manifest, agencyDir, argv, indexAgencies }: PreflightInput): Promise<void> {
  const refuse = (why: string): never => { throw new Error(`Nothing uploaded: publish would refuse ${manifest.releaseId}: ${why}`); };
  // The same reviewed holds publish takes: --allow, and config/gate-approvals.json.
  const overrides = gateOverridesForRun(argv);
  const overrideErrors = [...overrides.errors, ...unknownOverrideSlugs(overrides, indexAgencies.map(a => String(a.slug)))];
  if (overrideErrors.length) refuse(overrideErrors.join('\n'));
  const shapeError = manifestShapeError(manifest);
  if (shapeError) refuse(shapeError);

  // An agency taken from an earlier release (agencyReuse) matched its live files, so the copy built here stands for them.
  const built = (slug: string, suffix = '') => fs.existsSync(path.join(agencyDir, `${slug}${suffix}.json`));
  for (const [what, suffix] of [['route', ''], ['stretches', STRETCHES_SUFFIX]] as const) {
    const missing = publicAgenciesMissingFromRelease(indexAgencies, slug => built(slug, suffix));
    if (missing.length) refuse(`${missing.length} public agencies have no ${what} file in it: ${missing.join(', ')}.`);
  }

  const base = R2_PUBLIC_URL.replace(/\/$/, '');
  const getPublic = publicBucketGetter(base);
  const pointer = await getPublic(`${RELEASE_POINTER_KEY}?v=${Date.now().toString(36)}`);
  const currentRelease = pointer ? JSON.parse(pointer) as Partial<ReleaseManifest> : null;
  if (currentRelease?.generatedAt && Date.parse(currentRelease.generatedAt) >= Date.parse(manifest.generatedAt)) {
    refuse(`the public release (${currentRelease.releaseId}) is the same age or newer.`);
  }

  // The live code must read this release. Its MCP files aren't built yet, so publish checks those.
  const unreachable: string[] = [];
  const health = await readMcpHealth(async () => {
    unreachable.length = 0;
    return askMcpHealth([MCP_PILOT_ORIGIN, MCP_WORKERS_DEV_ORIGIN], unreachable);
  }, undefined, Number(process.env.ATLAS_MCP_HEALTH_RETRY_MS ?? MCP_HEALTH_RETRY_MS));
  const liveCodeError = liveCodePublishError(manifest, health, { releaseId: manifest.releaseId }, unreachable);
  if (liveCodeError?.includes(WAITS_FOR_DEPLOY)) console.log(`::warning::This release will wait for the next daily deploy: ${liveCodeError}`);
  else if (liveCodeError) refuse(liveCodeError);

  const { kept, blocked } = await runReleaseGate({
    manifest: { ...manifest, agencyReuse: undefined },
    currentRelease,
    indexAgencies,
    includedSlugs: indexAgencies.filter(a => isBuiltIntoTiles(a as TileInclusionAgency)).map(a => String(a.slug)),
    overrides,
    base,
    getPublic,
    getNext: async key => {
      const file = path.join(agencyDir, path.basename(key));
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    },
    source: 'build-pmtiles (before the upload)',
  });
  if (kept.length) console.log(`Publish will keep these on their live files (future-start): ${kept.join(', ')}`);
  if (blocked.length) {
    refuse(`the release diff gate blocked ${blocked.join(', ')}. `
      + 'Fix the data, or run again with --allow <slug>:<flag> for each reviewed red flag.');
  }
  console.log(`Every publish check that can run before the upload passed for ${manifest.releaseId}.`);
}
