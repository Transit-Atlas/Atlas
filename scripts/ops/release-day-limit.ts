/**
 * CIV-7610: whether a data release may start now (pipeline/releaseDayLimit.ts). Read-only: one listing of the bucket's release folders.
 *
 *   npm run release-day-limit                          exits 1, saying why, when today's release is already out
 *   npm run release-day-limit -- --wrong-service CIV-1 the live map shows service that doesn't run, as that item says
 *   npm run release-day-limit -- --weekly-refresh      Monday's refresh of every agency, as refresh-monday.yml starts it
 *   npm run release-day-limit -- --report              exits 0 either way and writes `held` (true or false) to GITHUB_OUTPUT
 */
import { appendFileSync } from 'node:fs';
import '../../pipeline/loadEnv';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { r2ListOneLevel } from '../../pipeline/r2';
import { dayLimitReason } from '../../pipeline/releaseDayLimit';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--wrong-service': 'value', '--weekly-refresh': 'flag', '--report': 'flag' });
const at = args.indexOf('--wrong-service');
const wrongService = at >= 0 ? args[at + 1] : undefined;
const weeklyRefresh = args.includes('--weekly-refresh');
// The weekly refresh goes either way, so a listing that fails must not stop it.
const releaseIds = weeklyRefresh ? [] : (await r2ListOneLevel('atlas/releases/')).folders;
const reason = dayLimitReason({ releaseIds, now: new Date(), weeklyRefresh, wrongService });
if (args.includes('--report')) {
  console.log(reason ?? 'A release may start today.');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `held=${reason != null}\n`);
} else if (reason) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${reason}` : reason);
  process.exit(1);
} else {
  console.log(wrongService ? `This release goes out as an extra one: ${wrongService} says the live map shows service that doesn't run.` : 'A release may start today.');
}
