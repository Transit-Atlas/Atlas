/**
 * CIV-7610: at most one release a day, by the Toronto calendar, since each one sends thousands of files to Cloudflare. A release counts
 * from its first upload, so one that failed or was refused after that counts too; one refused before it doesn't.
 *
 * Two things pass anyway: the weekly refresh refresh-monday.yml starts (stopping it would lose the week; one a person starts counts), and a release that
 * takes service that doesn't run off the live map, named by its Linear item.
 *
 * A new full run also waits while an earlier one's broken upload can still be finished, which sends only the files that are missing. Finishing
 * it sends every file before its checks, so one that can never pass them is complete after one try, and holds no full run (CIV-7794). The
 * daily feed check's small refresh, and a full one a person starts, wait for any rebuild that is built but not live, whose work a newer release would lose (CIV-7793).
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

/** A data run whose built release GitHub still keeps: when the job that built it started, and when it saved those files. */
export interface SavedRelease { runId: string; startedAt: Date; savedAt: Date }

/** When the job that saved a run's files began: its latest start before the save. The run's own date is when it was asked for, maybe before a wait. */
export function jobStart(starts: ReadonlyArray<string | null>, savedAt: Date): Date {
  const before = starts.map(s => new Date(s ?? NaN).getTime()).filter(t => t <= savedAt.getTime());
  if (!before.length) throw new Error('GitHub lists no job that ran before the files were saved.');
  return new Date(Math.max(...before));
}

export interface UnfinishedInput {
  releaseIds: readonly string[];
  liveId: string;
  now: Date;
  /** Whether every file of a release is up. */
  complete(releaseId: string): Promise<boolean>;
  /** The saved files of broken uploads, newest first. */
  saved(since: Date): Promise<SavedRelease[]>;
}

/** A built release that isn't live. No id: its first file never went up, so only the run that built it knows it. No run: nothing is left to send. */
export interface Unfinished { releaseId: string | null; runId: string | null }

function builtOrThrow(liveId: string): Date {
  const live = releaseBuiltAt(liveId);
  if (!live) throw new Error(`Could not tell when the live release was built: ${JSON.stringify(liveId)}.`);
  return live;
}

/** The release a run built: the newest one between its start and the moment it saved the files. */
const builtBy = (run: SavedRelease, releaseIds: readonly string[]): string | null => releaseIds.map(id => ({ id, at: releaseBuiltAt(id) }))
  .filter((r): r is { id: string; at: Date } => r.at != null && r.at >= run.startedAt && r.at <= run.savedAt)
  .sort((a, b) => b.at.getTime() - a.at.getTime())[0]?.id ?? null;

/** The newest release whose upload broke off and can still be finished with publish-built-release.yml, or null. */
export async function unfinishedRelease({ releaseIds, liveId, now, complete, saved }: UnfinishedInput): Promise<Unfinished | null> {
  const live = builtOrThrow(liveId);
  for (const run of await saved(live)) {
    if (run.savedAt <= live || now.getTime() - run.savedAt.getTime() >= KEPT_MS) continue;
    const releaseId = builtBy(run, releaseIds);
    if (releaseId && (releaseBuiltAt(releaseId)! <= live || await complete(releaseId))) continue;
    return { releaseId, runId: run.runId };
  }
  return null;
}

/**
 * CIV-7793: the newest rebuild that is built but not live, whatever stopped it (its upload, a check or a refused publish), or null: any other
 * release going live first would lose it. `saved` lists rebuilds only.
 */
export async function unfinishedRebuild({ releaseIds, liveId, now, isRebuild, saved }: Omit<UnfinishedInput, 'complete'> & {
  /** Whether a release was made by a rebuild. */
  isRebuild(releaseId: string): Promise<boolean>;
}): Promise<Unfinished | null> {
  const live = builtOrThrow(liveId);
  const broken = await unfinishedRelease({ releaseIds, liveId, now, saved, complete: async () => false });
  if (broken) return broken;
  const waiting = releaseIds.map(id => ({ id, at: releaseBuiltAt(id) }))
    .filter((r): r is { id: string; at: Date } => r.at != null && r.at > live && now.getTime() - r.at.getTime() < KEPT_MS)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const { id } of waiting) if (await isRebuild(id)) return { releaseId: id, runId: null };
  return null;
}

const finishWith = ({ releaseId, runId }: Unfinished): string => {
  const release = releaseId ?? `the release its last lines name (https://github.com/Transit-Atlas/Atlas/actions/runs/${runId})`;
  const config = runId ? "the config_ref that run's last lines name" : 'config_ref: the head commit of the config pull request that rebuild opened, or the commit it was built from if it opened none';
  return `Run publish-built-release.yml with release_id=${release}${runId ? `, upload_run_id=${runId}` : ''} and ${config}. `;
};

export const unfinishedReason = (found: Unfinished): string =>
  `${found.releaseId ?? `The release run ${found.runId} built`}'s upload broke off and can still be finished, which sends only the files that are missing; a new full run would send all of them again. `
  + finishWith(found)
  + 'A wrong config_ref or a missing allow only needs it run again; if its check of the map tiles fails there too, start a new full run (the one-a-day limit still counts). '
  + "Only when the live map shows service that doesn't run may a new one go now, with that Linear item as wrong_service.";

/** Why a refresh waits: the daily feed check's small one, or a full one a person starts. */
export const rebuildWaitsReason = (found: Unfinished): string =>
  `${found.releaseId ?? `The release run ${found.runId} built`} is a rebuild that is built but not live, and a refresh going live first would lose it, so this waits. `
  + finishWith(found) + 'To give it up instead, start a refresh of a few agencies by hand. Left alone, this wait ends 3 days after it was built.';
