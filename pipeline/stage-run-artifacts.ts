/**
 * CIV-7610: sends the agency files a rebuild held on this machine to its own folder in R2, once its release is up.
 *
 *   npx tsx pipeline/stage-run-artifacts.ts --run-prefix atlas/runs/<run id>          send what isn't there yet
 *   npx tsx pipeline/stage-run-artifacts.ts --run-prefix atlas/runs/<run id> --check  read-only: fails unless every file is up
 */
import './loadEnv.js';
import { r2Get, r2ListObjects, r2Put } from './r2.js';
import { putStoredJsonFile } from './compressedFiles.js';
import { runWithConcurrency } from './utils.js';
import { parseRunPrefixArg, runFilesCompleteKey, type RunFilesMark } from './runArtifacts.js';
import { readHeldRun, sendHeldRun } from './heldRunFiles.js';
import { assertKnownFlags } from './cliFlags.js';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--run-prefix': 'value', '--check': 'flag' });
const prefix = parseRunPrefixArg(args, '--run-prefix');
if (!prefix) throw new Error('--run-prefix atlas/runs/<run id> is required.');

if (args.includes('--check')) {
  const mark = await r2Get(runFilesCompleteKey(prefix));
  if (mark == null) throw new Error(`The agency files under ${prefix}/ never all went up, so its release can't be published from here. Resume that run with start_at=pmtiles, or finish it with publish-built-release.yml if its upload broke off.`);
  console.log(`All ${(JSON.parse(mark) as RunFilesMark).files} agency files are up under ${prefix}/.`);
} else {
  const { sent, there } = await sendHeldRun(readHeldRun(prefix), {
    list: r2ListObjects,
    putFile: async (key, file) => { await putStoredJsonFile(key, file); },
    put: async (key, body) => { await r2Put(key, body); },
  }, async tasks => { await runWithConcurrency(tasks, 16); });
  console.log(`Agency files under ${prefix}/: ${sent} sent, ${there} already there.`);
}
