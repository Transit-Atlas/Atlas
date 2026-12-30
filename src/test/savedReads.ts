/**
 * CIV-7888: saved answers for a test whose code also reads our public files or the live reader on its way to what the test checks.
 * Import it for its effect (`import '../src/test/savedReads'`). The published on-demand release answers as one with no zones, and every other
 * file or recording as one that isn't there. A test that is about such a read gives its own answer instead (stubGlobal, or the store it uses).
 */
import { DEFAULT_BETA_R2_PUBLIC_URL, DEFAULT_R2_PUBLIC_URL, LIVE_READ_ORIGIN } from '../../shared/rules/paths';
import { ON_DEMAND_PREFIX, ON_DEMAND_SCHEMA_VERSION, type OnDemandIndex, type OnDemandManifest } from '../../shared/onDemandData';

const release = { schemaVersion: ON_DEMAND_SCHEMA_VERSION, version: 'saved', generatedAt: '2026-12-28T00:00:00Z' };
const zones = `${DEFAULT_BETA_R2_PUBLIC_URL}/${ON_DEMAND_PREFIX}/`;
const saved: Record<string, OnDemandManifest | OnDemandIndex> = {
  [`${zones}manifest.json`]: { ...release, indexKey: 'v/saved/index.json' },
  [`${zones}v/saved/index.json`]: { ...release, services: [] },
};
const OURS = [DEFAULT_R2_PUBLIC_URL, DEFAULT_BETA_R2_PUBLIC_URL, LIVE_READ_ORIGIN];

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!OURS.some(origin => url.startsWith(`${origin}/`))) return real(input, init);
  return url in saved ? Response.json(saved[url]) : Response.json({}, { status: 404 });
};
