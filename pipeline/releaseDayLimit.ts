/**
 * CIV-7610: at most one release a day, by the Toronto calendar, since each one sends thousands of files to Cloudflare. A release counts
 * from its first upload, so one that failed or was refused after that counts too; one refused before it doesn't.
 *
 * Two things pass anyway: the weekly refresh refresh-monday.yml starts (stopping it would lose the week; one a person starts counts), and a release that
 * takes service that doesn't run off the live map, named by its Linear item.
 *
 * A new full run also waits while an earlier one's broken upload can still be finished, which sends only the files that are missing. Finishing
 * it sends every file before its checks, so one that can never pass them is complete after one try, and stops waiting (CIV-7794). The daily
 * feed check's small refresh waits only for a broken rebuild, whose work a newer release would lose (CIV-7793).
 */
import { localDateIn } from '../shared/onDemandAvailability.js';

const TORONTO = 'America/Toronto';

/** When a release was built, from its id (release-<milliseconds in base 36>), or null for a name that isn't one. */
export function releaseBuiltAt(id: string): Date | null {
  const m = /^release-([a-z0-9]{8,9})$/.exec(id);
  return m ? new Date(parseInt(m[1], 36)) : null;
}

export interface DayLimitInput {
  /** Every release folder in the bucket, by id. */
  releaseIds: readonly string[];
  now: Date;
  /** The weekly refresh refresh-monday.yml started, not one a person did. */
  weeklyRefresh?: boolean;
  /** The Linear item saying the live map shows service that doesn't run. */
  wrongService?: string;
}

/** Why a release may not start now, or null when it may. */
export function dayLimitReason({ releaseIds, now, weeklyRefresh, wrongService }: DayLimitInput): string | null {
  if (wrongService && !/^CIV-\d+$/.test(wrongService)) return `"${wrongService}" isn't a Linear item (CIV-123).`;
  if (weeklyRefresh || wrongService) return null;
  const today = localDateIn(TORONTO, now);
  const already = releaseIds.filter(id => { const at = releaseBuiltAt(id); return at != null && localDateIn(TORONTO, at) === today; }).sort();
  if (!already.length) return null;
  return `There is one release a day, and today's (${today}) already sent its files: ${already.join(', ')}. This can go out tomorrow. `
    + "Only when the live map shows service that doesn't run may another go today, with that Linear item as wrong_service.";
}

/** How long keep-built-release keeps the files of an upload that broke off. */
const KEPT_MS = 3 * 86_400_000;

export interface UnfinishedInput {
  releaseIds: readonly string[];
  liveId: string;
  now: Date;
  /** Whether every file of a release is up. */
  complete(releaseId: string): Promise<boolean>;
  /** The saved files of broken uploads, newest first: the run that saved each, and when. */
  saved(since: Date): Promise<Array<{ runId: string; savedAt: Date }>>;
}

/** The newest release whose upload broke off and can still be finished with publish-built-release.yml, or null. */
export async function unfinishedRelease({ releaseIds, liveId, now, complete, saved }: UnfinishedInput): Promise<{ releaseId: string; runId: string } | null> {
  const live = releaseBuiltAt(liveId);
  if (!live) throw new Error(`Could not tell when the live release was built: ${JSON.stringify(liveId)}.`);
  const waiting = releaseIds.map(id => ({ id, at: releaseBuiltAt(id) }))
    .filter((r): r is { id: string; at: Date } => r.at != null && r.at > live && now.getTime() - r.at.getTime() < KEPT_MS)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const [i, { id, at }] of waiting.entries()) {
    if (await complete(id)) continue;
    // Saved after this release was built and before the next one was: its own files.
    const next = waiting[i - 1]?.at;
    const run = (await saved(at)).find(s => s.savedAt > at && (!next || s.savedAt < next));
    if (run) return { releaseId: id, runId: run.runId };
  }
  return null;
}

export const unfinishedReason = ({ releaseId, runId }: { releaseId: string; runId: string }): string =>
  `${releaseId}'s upload broke off and can still be finished, which sends only the files that are missing; a new full run would send all of them again. `
  + `Run publish-built-release.yml with release_id=${releaseId}, upload_run_id=${runId} and the config_ref that run's last lines name. `
  + 'If its checks refuse the release after that, it stops holding new runs: start a new one (the one-a-day limit still counts). '
  + "Only when the live map shows service that doesn't run may a new one go now, with that Linear item as wrong_service.";
