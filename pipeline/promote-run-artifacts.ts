/**
 * Promote a published rebuild's agency files to top-level (CIV-522).
 *
 *   npx tsx pipeline/promote-run-artifacts.ts --run-prefix atlas/runs/<run id>
 *
 * Run only after publish-data-release has made the release built from that prefix public: it copies
 * every file the run staged under the prefix to `atlas/<name>.json`, the copies local dev and
 * beta-only agencies read, then bumps the public data version. Safe to run again after a failure.
 * Writes to R2, like every publish step.
 */
import './loadEnv.js';
import { r2Get, r2ListObjects, r2ListOneLevel } from './r2.js';
import { putStoredJson } from './compressedFiles.js';
import { bumpPublicDataVersion } from './dataVersion.js';
import { runWithConcurrency } from './utils.js';
import { parseRunPrefixArg, promoteRunArtifacts } from './runArtifacts.js';
import { assertKnownFlags } from './cliFlags.js';

assertKnownFlags(process.argv.slice(2), { '--run-prefix': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const prefix = parseRunPrefixArg(process.argv.slice(2), '--run-prefix');
if (!prefix) throw new Error('--run-prefix atlas/runs/<run id> is required.');

const { promoted, skipped, newer } = await promoteRunArtifacts(prefix, {
  list: r2ListObjects,
  listTopLevel: async () => (await r2ListOneLevel('atlas/')).objects,
  get: r2Get,
  put: async (key, body) => { await putStoredJson(key, body); },
}, async tasks => { await runWithConcurrency(tasks, 16); });
for (const key of skipped) console.warn(`  left in place (not an agency file): ${key}`);
if (newer.length) console.log(`Left in place, written after this run's copy (${newer.length}): ${newer.join(', ')}`);
if (promoted + newer.length === 0) {
  // Every agency was refused, or the run predates staging: the top-level files already match.
  console.warn(`Nothing staged under ${prefix}/; top-level files unchanged.`);
} else {
  console.log(`Promoted ${promoted} files from ${prefix}/ to top-level.`);
  await bumpPublicDataVersion(`promote ${prefix}`);
}
