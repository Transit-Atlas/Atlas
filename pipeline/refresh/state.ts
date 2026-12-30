/** Refresh run state: env check, CLI flags and the release diff gate's per-run lists (CIV-4131, split out of refresh.ts). */
import { LOADED_ENV_FILE, isProductionPublicR2Bucket } from '../loadEnv.js';
import { r2Get } from '../r2.js';
import { COUNTRY_LAUNCH_FLAG } from '../countryLaunchGate.js';
import { gateOverridesForRun, hiddenPeerReader, liveReleaseAgencies, releaseBaselineReader, type GateFlag, type GatePeer, type RegistryAgency } from '../releaseDiff.js';
import { assertKnownFlags } from '../cliFlags.js';
import type { AgencyIdNote } from '../leftOutAgencyIds.js';

console.log(`  env: ${LOADED_ENV_FILE} (bucket=${process.env.R2_BUCKET_NAME ?? '?'}${isProductionPublicR2Bucket() ? ' [PRODUCTION]' : ' [non-prod]'})`);

if (!process.env.R2_ACCESS_KEY_ID) {
  console.error('Missing R2 credentials. Add R2_* vars to .env.local or .env.staging');
  process.exit(1);
}

export const FLAG_ARGS = new Set(['--force', COUNTRY_LAUNCH_FLAG]);
// --allow <slug>:<flag> and --allow-drop are pulled out first so they are never read as slugs.
assertKnownFlags(process.argv.slice(2), { '--force': 'flag', '--i-am-launching-country': 'flag', '--allow-drop': 'flag', '--allow': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
// CIV-5222: Ryan's approved holds (config/gate-approvals.json) count as --allow.
export const gateOverrides = gateOverridesForRun(process.argv.slice(2));
export const rawArgs = gateOverrides.rest;
export const forceRefresh = rawArgs.includes('--force');
export const forceCountryLaunch = rawArgs.includes(COUNTRY_LAUNCH_FLAG);
export const onlySlugs = rawArgs.filter(a => !FLAG_ARGS.has(a));

// Release diff gate state for this run: registry for duplicate peers, outputs
// already gated (their new data is what peers will see), cached live summaries
// and every flag raised, for the report.
export let gateRegistry: RegistryAgency[] = [];
export function setGateRegistry(registry: RegistryAgency[]): void {
  gateRegistry = registry;
}
export const gateRunPeers: GatePeer[] = [];
export const gateFlags: GateFlag[] = [];
export const gateChecked: string[] = [];
/** CIV-7321: agency ids that appeared or gained routes in a feed whose config leaves them out or doesn't name them, for the report. */
export const agencyIdNotes: AgencyIdNote[] = [];
// The baseline is the public release's copy, never a top-level file a failed run may have rewritten (CIV-522).
export const readRefreshLive = releaseBaselineReader(r2Get);
export const readHiddenPeer = hiddenPeerReader(r2Get);
let listed: Promise<ReadonlySet<string>> | null = null;
export const refreshLiveListed = (): Promise<ReadonlySet<string>> => (listed ??= liveReleaseAgencies(r2Get));
