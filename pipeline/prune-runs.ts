/**
 * The old-rebuild-folder clean-up by hand (pipeline/pruneRuns.ts; CIV-2995, CIV-6066). Dry run by default.
 *
 *   npm run prune-runs                       list what would be deleted
 *   npm run prune-runs -- --apply            delete it (a live-bucket write: needs the go-ahead first)
 *   npm run prune-runs -- --apply --max 16   the same, when the list is longer than the limit
 */
import './loadEnv.js';
import { pruneOldRuns } from './pruneRuns.js';
import { assertKnownFlags } from './cliFlags.js';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--apply': 'flag', '--max': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const max = args.includes('--max') ? Number(args[args.indexOf('--max') + 1]) : undefined;
if (max !== undefined && (!Number.isInteger(max) || max < 1)) throw new Error('--max must be a whole number of run folders.');
await pruneOldRuns({ dryRun: !args.includes('--apply'), maxRuns: max });
