/**
 * CIV-522: a rebuild writes its agency files under its own run prefix, `atlas/runs/<run id>/`, not
 * over the top-level `atlas/<slug>.json` files. build-pmtiles builds the release from that prefix
 * (`--source-prefix`), and only after publish-data-release has made the release public does the
 * promote step copy the run's files to top-level. A run that stops anywhere before that (a gate
 * refusal, a tile or verify failure, a cancel or a timeout) leaves only its own prefix, which nothing
 * reads, so the top-level files stay what was last published.
 *
 * Not "staging": that name is already the beta bucket (ATLAS_ENV=staging).
 */

import { STRETCHES_SUFFIX } from '../shared/rules/paths.js';

/** The files each agency publishes, as `${slug}${suffix}.json`. */
// CIV-3205: '-timetable' is read only by the MCP release build, never by the map. CIV-1092: '-stretches' is the "Combine shared stretches" lines.
export const AGENCY_ARTIFACT_SUFFIXES = ['', '-stops', '-corridors', '-trips', '-stops-meta', '-sections', '-stop-edges', '-timetable', STRETCHES_SUFFIX] as const;

/**
 * CIV-3205: the timetable files (about 0.9 GB for every agency) go up to R2 with each agency's other files. CIV-5095
 * (Ryan, 2026-12-11, picked "turn the timetable upload on in every scheduled rebuild"): on by default, since a timetable
 * uploaded once went stale (#1568); ATLAS_TIMETABLE_UPLOAD=0 skips it for one run. Local files are always written.
 */
export const timetableUploadOn = (env: Record<string, string | undefined> = process.env): boolean => env.ATLAS_TIMETABLE_UPLOAD !== '0';
/** The suffixes a run uploads: every one, the timetable's only when its upload is on. */
export const uploadedArtifactSuffixes = (env: Record<string, string | undefined> = process.env) => AGENCY_ARTIFACT_SUFFIXES.filter(s => s !== '-timetable' || timetableUploadOn(env));

/** One agency's processed files, by suffix (AGENCY_ARTIFACT_SUFFIXES). */
export type AgencyArtifactFiles = Record<(typeof AGENCY_ARTIFACT_SUFFIXES)[number], string>;

/**
 * CIV-5043: the one list of R2 keys and bodies an agency's processing uploads, shared by process-gtfs and refreshAgency:
 * every file of uploadedArtifactSuffixes as `atlas/${slug}${suffix}.json` in that order (the main GeoJSON first). CIV-5747:
 * the Live polling sidecar is no longer written; nothing read it.
 */
export function agencyUploadList(
  slug: string,
  files: AgencyArtifactFiles,
  env: Record<string, string | undefined> = process.env,
): Array<[key: string, body: string]> {
  return uploadedArtifactSuffixes(env).map(suffix => [`atlas/${slug}${suffix}.json`, files[suffix]]);
}

export const RUN_ARTIFACT_ROOT = 'atlas/runs';

/** The prefix a run writes under. A run id is the workflow run id, or any short token for a local run. */
export function runArtifactPrefix(runId: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId)) throw new Error(`Bad run id for the run prefix: ${JSON.stringify(runId)}`);
  return `${RUN_ARTIFACT_ROOT}/${runId}`;
}

/**
 * The value of `flag` (`--run-prefix atlas/runs/123`), or null when absent. Only a prefix under
 * RUN_ARTIFACT_ROOT is accepted, so a typo can never point a write or a promote at top-level files.
 */
export function parseRunPrefixArg(argv: readonly string[], flag: string): string | null {
  const i = argv.indexOf(flag);
  if (i < 0) return null;
  const value = argv[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value such as ${RUN_ARTIFACT_ROOT}/<run id>.`);
  const prefix = value.replace(/\/+$/, '');
  if (runArtifactPrefix(prefix.slice(RUN_ARTIFACT_ROOT.length + 1)) !== prefix) {
    throw new Error(`${flag} must be ${RUN_ARTIFACT_ROOT}/<run id>, got ${JSON.stringify(value)}.`);
  }
  return prefix;
}

/** CIV-7610: written last, once every agency file of the run is up (RunFilesMark). */
export const runFilesCompleteKey = (prefix: string): string => `${prefix}/complete`;

export interface RunFilesMark {
  files: number;
  /** When the reprocess made them. They can go up days later, so their own dates don't say whether a refresh has written since. */
  madeAt: string;
}

/** Written by a rebuild as soon as its files are made, still unsent: a refresh leaves out only stored files newer than this (unchangedUploads.ts). */
export const REBUILD_MADE_KEY = 'atlas/rebuild-made.json';

/** The agencies a run staged: those whose route file is under the prefix (keys from one listing). */
export function stagedAgencySlugs(keys: readonly string[], prefix: string, slugs: readonly string[]): Set<string> {
  const present = new Set(keys);
  return new Set(slugs.filter(slug => present.has(`${prefix}/${slug}.json`)));
}

/** The top-level key a staged key promotes to: `atlas/runs/<id>/ttc-stops.json` -> `atlas/ttc-stops.json`. */
export function promotedKey(stagedKey: string, prefix: string): string | null {
  if (!stagedKey.startsWith(`${prefix}/`)) return null;
  const name = stagedKey.slice(prefix.length + 1);
  return name && !name.includes('/') && name.endsWith('.json') ? `atlas/${name}` : null;
}

interface StoredFile { key: string; lastModified: Date | null }

export interface PromoteStore {
  /** The files under the run's prefix, with when each was written. */
  list(prefix: string): Promise<StoredFile[]>;
  /** The top-level agency files (atlas/<name>.json), with when each was written. */
  listTopLevel(): Promise<StoredFile[]>;
  get(key: string): Promise<string | null>;
  put(key: string, body: string): Promise<void>;
}

/**
 * Copy every file the run staged to its top-level key. Run only after the release is public: the
 * files are then what users already see. Safe to repeat, and a promote that stops halfway leaves
 * top-level files that are each either the last or the new published copy.
 *
 * CIV-7610: a top-level file written after the run made its own stays. A refresh wrote it since, and as the feed is then unchanged, no later
 * refresh would put it back. On a second try the files the first one copied stay for the same reason.
 */
export async function promoteRunArtifacts(
  prefix: string,
  store: PromoteStore,
  runAll: (tasks: Array<() => Promise<void>>) => Promise<void>,
): Promise<{ promoted: number; skipped: string[]; newer: string[] }> {
  const listed = await store.list(`${prefix}/`);
  // Without the mark some files never went up, and the missing ones would keep last time's copy without a word (CIV-7610).
  const mark = await store.get(runFilesCompleteKey(prefix));
  if (mark == null) throw new Error(`The agency files under ${prefix}/ never all went up; nothing was copied.`);
  const madeAt = new Date((JSON.parse(mark) as RunFilesMark).madeAt);
  if (Number.isNaN(madeAt.getTime())) throw new Error(`${runFilesCompleteKey(prefix)} doesn't say when the files were made; nothing was copied.`);
  const staged = listed.filter(f => f.key !== runFilesCompleteKey(prefix));
  const writtenAt = new Map((await store.listTopLevel()).map(f => [f.key, f.lastModified]));
  const newer: string[] = [];
  const skipped: string[] = [];
  const tasks: Array<() => Promise<void>> = [];
  for (const { key } of staged) {
    const target = promotedKey(key, prefix);
    if (!target) { skipped.push(key); continue; }
    const topLevel = writtenAt.get(target);
    if (topLevel && topLevel > madeAt) { newer.push(target); continue; }
    tasks.push(async () => {
      const body = await store.get(key);
      if (body == null) throw new Error(`Staged file vanished before promote: ${key}`);
      await store.put(target, body);
    });
  }
  await runAll(tasks);
  return { promoted: tasks.length, skipped, newer };
}
