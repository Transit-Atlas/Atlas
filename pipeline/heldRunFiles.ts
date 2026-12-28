/**
 * CIV-7610: a rebuild's agency files stay on the machine that made them until every check before the upload has passed. The tile build and
 * the MCP files read them there; stage-run-artifacts.ts then sends them to the run's own folder, from where they are copied to
 * top-level once the release is public (runArtifacts.ts).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { uploadedAsBuilt } from './builtRelease.js';
import { REBUILD_MADE_KEY, runFilesCompleteKey, type RunFilesMark } from './runArtifacts.js';

/** The reprocess's folder: each agency's files in <slug>/<slug><suffix>.json. */
export const HELD_RUN_DIR = 'tmp/derived-reprocess';
const LIST = 'held-run.json';

export interface HeldRun {
  /** Where the files will go: atlas/runs/<run id>. */
  prefix: string;
  /** The agencies written, refused and failed ones left out. */
  slugs: string[];
  /** The files each has that go up (the timetable only when its upload is on). */
  suffixes: string[];
  /** When they were made (RunFilesMark). */
  madeAt: string;
}

export function writeHeldRun(run: HeldRun, dir = HELD_RUN_DIR): void {
  writeFileSync(join(dir, LIST), JSON.stringify(run));
}

/**
 * Lists the files the reprocess has just made, dated by the real clock, since R2's own dates are compared with it. The mark goes up at once,
 * the one thing sent before the checks: without it a refresh could leave out a file that finishing this run later would replace.
 */
export async function holdRun(run: Omit<HeldRun, 'madeAt'>, put: (key: string, body: string) => Promise<unknown>, dir = HELD_RUN_DIR): Promise<void> {
  const madeAt = new Date().toISOString();
  await put(REBUILD_MADE_KEY, JSON.stringify({ run: run.prefix, madeAt }));
  writeHeldRun({ ...run, madeAt }, dir);
}

/** The held run in `dir`, which must be the one `prefix` names. */
export function readHeldRun(prefix: string | null | undefined, dir = HELD_RUN_DIR): HeldRun {
  const file = resolve(dir, LIST);
  if (!existsSync(file)) throw new Error(`No ${file}: the reprocess left no files here.`);
  const run = JSON.parse(readFileSync(file, 'utf8')) as HeldRun;
  if (run.prefix !== prefix) throw new Error(`The files in ${dir} are for ${run.prefix}, not ${prefix}.`);
  return run;
}

export const heldFilePath = (slug: string, suffix: string, dir = HELD_RUN_DIR): string => join(dir, slug, `${slug}${suffix}.json`);

/** One held file, or null when it doesn't go up. One that should be here and isn't stops the run. */
export function readHeldFile(run: HeldRun, slug: string, suffix: string, dir = HELD_RUN_DIR): string | null {
  return run.slugs.includes(slug) && run.suffixes.includes(suffix) ? readFileSync(heldFilePath(slug, suffix, dir), 'utf8') : null;
}

export interface HeldRunStore {
  list(prefix: string): Promise<Array<{ key: string; size: number | null; etag?: string | null }>>;
  putFile(key: string, filePath: string): Promise<void>;
  put(key: string, body: string): Promise<void>;
}

/** Sends what the run's folder doesn't hold yet, so a broken try picks up where it stopped; the mark saying all are up goes last. */
export async function sendHeldRun(run: HeldRun, store: HeldRunStore, runAll: (tasks: Array<() => Promise<void>>) => Promise<void>, dir = HELD_RUN_DIR): Promise<{ sent: number; there: number }> {
  const inR2 = new Map((await store.list(`${run.prefix}/`)).map(o => [o.key, o] as const));
  const files = run.slugs.flatMap(slug => run.suffixes.map(suffix => ({ key: `${run.prefix}/${slug}${suffix}.json`, path: heldFilePath(slug, suffix, dir) })));
  const missing = files.filter(f => !uploadedAsBuilt(f.path, inR2.get(f.key), true));
  await runAll(missing.map(f => () => store.putFile(f.key, f.path)));
  await store.put(runFilesCompleteKey(run.prefix), JSON.stringify({ files: files.length, madeAt: run.madeAt } satisfies RunFilesMark));
  return { sent: missing.length, there: files.length - missing.length };
}
