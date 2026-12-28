/**
 * CIV-7610: whether a data release may start now (pipeline/releaseDayLimit.ts). Read-only: one listing of the bucket's release folders, and
 * for a full run a few small files and GitHub's list of saved files.
 *
 *   npm run release-day-limit                          exits 1, saying why, when today's release is already out
 *   npm run release-day-limit -- --wrong-service CIV-1 the live map shows service that doesn't run, as that item says
 *   npm run release-day-limit -- --weekly-refresh      Monday's refresh of every agency, as refresh-monday.yml starts it
 *   npm run release-day-limit -- --full-run          a rebuild, or a refresh of every agency: also waits for a broken upload that can be finished
 *   npm run release-day-limit -- --report              exits 0 either way and writes `held` (true or false) to GITHUB_OUTPUT
 */
import { appendFileSync } from 'node:fs';
import '../../pipeline/loadEnv';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { r2Get, r2ListOneLevel } from '../../pipeline/r2';
import { dayLimitReason, unfinishedReason, unfinishedRelease } from '../../pipeline/releaseDayLimit';
import { runFilesCompleteKey } from '../../pipeline/runArtifacts';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--wrong-service': 'value', '--weekly-refresh': 'flag', '--full-run': 'flag', '--report': 'flag' });
const at = args.indexOf('--wrong-service');
const wrongService = at >= 0 ? args[at + 1] : undefined;
const weeklyRefresh = args.includes('--weekly-refresh');
// The weekly refresh goes either way, so a listing that fails must not stop it.
const releaseIds = weeklyRefresh ? [] : (await r2ListOneLevel('atlas/releases/')).folders;

/** Every file of a release is up: the MCP manifest goes up after all its own, and a rebuild's agency files have their own mark. */
async function complete(id: string): Promise<boolean> {
  const [manifest, mcp] = await Promise.all([r2Get(`atlas/releases/${id}/manifest.json`), r2Get(`atlas/releases/${id}/mcp/manifest.json`)]);
  if (manifest == null || mcp == null) return false;
  const { sourcePrefix } = JSON.parse(manifest) as { sourcePrefix?: string };
  return !sourcePrefix || await r2Get(runFilesCompleteKey(sourcePrefix)) != null;
}

/** The runs whose built release GitHub still keeps, saved since `since`, newest first. */
async function saved(since: Date): Promise<Array<{ runId: string; savedAt: Date }>> {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN, found: Array<{ runId: string; savedAt: Date }> = [];
  for (let page = 1; page <= 20; page++) {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? 'Transit-Atlas/Atlas'}/actions/artifacts?per_page=100&page=${page}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'atlas-pipeline', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`GitHub's list of saved files: HTTP ${res.status}.`);
    const { artifacts } = await res.json() as { artifacts: Array<{ name: string; expired: boolean; created_at: string }> };
    for (const a of artifacts) if (!a.expired && /^built-release-\d+$/.test(a.name)) found.push({ runId: a.name.slice('built-release-'.length), savedAt: new Date(a.created_at) });
    if (artifacts.length < 100 || new Date(artifacts.at(-1)!.created_at) < since) break;
  }
  return found;
}

let reason = dayLimitReason({ releaseIds, now: new Date(), weeklyRefresh, wrongService });
if (!reason && !weeklyRefresh && !wrongService && args.includes('--full-run')) {
  const liveId = (JSON.parse((await r2Get('atlas/release.json')) ?? '{}') as { releaseId?: string }).releaseId ?? '';
  const unfinished = await unfinishedRelease({ releaseIds, liveId, now: new Date(), complete, saved });
  if (unfinished) reason = unfinishedReason(unfinished);
}
if (args.includes('--report')) {
  console.log(reason ?? 'A release may start today.');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `held=${reason != null}\n`);
} else if (reason) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${reason}` : reason);
  process.exit(1);
} else {
  console.log(wrongService ? `This release goes out as an extra one: ${wrongService} says the live map shows service that doesn't run.` : 'A release may start today.');
}
