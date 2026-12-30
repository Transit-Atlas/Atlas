/**
 * CIV-7613: one copy of a release's files, shared by every cloud job. On December 25, 44 jobs each read the same 14,000 or so
 * MCP files again, 603,001 billed reads. A job keeps each release file it reads (cloud-job-share.sh hands them to later jobs
 * as an artifact), and a later job answers from those instead of R2.
 *
 * A kept file is used only while R2's own listing gives that key the same ETag, and only if its bytes still hash to it. So a
 * copy can't answer for another release, for a file rewritten since, or with bytes R2 never served. The ETag of a file sent in
 * one piece is its MD5; one sent in several (100 MB and over) has no such check and is always read from R2.
 *
 * CIV-7745: that listing is kept too (about 46 billed requests for one MCP folder, 45 jobs a day). Its name holds when the
 * folder's manifest was written, and a rebuild writes its manifest last, so a list is only ever found for the build it is of.
 * CIV-7761: so is the list of a release's agency files, which the release's own manifest is written after.
 *
 * CIV-7771: a file missing from such a list is taken as never made only while the list looks whole; else storage is asked.
 *
 * CIV-7761: public agencies' timetables (atlas/<slug>-timetable.json) are kept too, apart from the release's files. A refresh
 * rewrites them one at a time and nothing says when, so theirs is always R2's own listing, at most MCP_FILE_CACHE_SECONDS old.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { listedHash, MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck.js';
import { agencyFileKey, type AgencyFilePointer, agencySlugOfFile, TIMETABLE_SUFFIX } from '../../shared/agencyReuse.js';
import { isPackFile, splitPaths } from '../../shared/mcpSplitStore.js';
import { releaseAgenciesPrefix, releaseMcpPrefix, releasePrefixOf } from '../../shared/rules/paths.js';
import type { StoredObject } from './cloudJobData.js';

export const SHARED_FILES = 'cloud-job-release-files';
/** CIV-7773: dry runs keep theirs apart: a whole copy of what they read of the live release's agency files. A cloud job after agency files looks there first. */
export const DRY_RUN_FILES = 'dry-run-release-files';
export const SHARED_TIMETABLES = 'cloud-job-timetable-files';
/** Where the agencies' timetables are: a folder to this file, though much else is in it. */
export const TIMETABLES = 'atlas';
const TIMETABLE = new RegExp(`^${TIMETABLES}/([a-z0-9][a-z0-9-]*)-timetable\\.json$`);
/** The agency a timetable is of; null for any other key. */
export const timetableSlug = (key: string): string | null => TIMETABLE.exec(key)?.[1] ?? null;
/** This code: a job runs its own branch's, and a list is believed as it stands, so only jobs with the same code share one. */
const CODE = ['releaseCopy.ts', 'cloud-job-data.ts'].map(name => readFileSync(join(import.meta.dirname, name), 'utf8')).join('\n');
/** The name a folder's kept list goes by: the folder, when its manifest was written, and the code that made the list. */
export const listName = (folder: string, stamp: string, code = CODE): string => `cloud-job-release-list-${createHash('md5').update([folder, stamp, code].join('\n')).digest('hex')}`;
/** Reads of one folder before its listing and the shared files are fetched: a job after a few files costs less without them. */
export const LIST_AFTER = 25;
/** The same for the timetables, whose listing (about ten billed requests) is made again every five minutes they are read. */
export const TIMETABLES_AFTER = 60;
/** The most earlier jobs' files one job fetches. With 8, small ones crowded out the big one before them (CIV-7761). */
const MOST_PARTS = 20;
/** A folder counts as covered with this share of its files at hand, so no more earlier jobs' files are fetched for it. */
const COVERED = 0.98;
/** The longest one read waits for the listing and earlier jobs' files before R2 answers it: MCP reads give up after 30 seconds. */
export const WAIT_MS = 15_000;
/** The longest a folder's reads wait between them. After that none waits until the files are there, so a hung fetch costs a job this once. */
export const WAIT_ALL_MS = 90_000;
/** How soon a listing that failed is tried again. */
export const RETRY_MS = 30_000;
/** Tries at one file, and the wait before the second (twice that before the third): one dropped connection stopped a job after 8,918 reads. */
export const TRIES = 3, RETRY_READ_MS = 500;
/** Disk left for the job itself: with less free, nothing more is kept. */
export const KEEP_FREE = 3e9;
/** Unpacked size for each compressed byte of an earlier job's files, on the high side, for the room they need. */
const UNPACKED = 12;

/** Bytes that aren't what R2 says it holds: never served. */
export class WrongBytes extends Error { override name = 'WrongBytes'; }
/**
 * A release's files were rewritten under the job, so what it reads now wouldn't match what it read before: no more is served, and
 * cloud-job.sh fails the job. Reading only R2 from there on would mix old and new just the same.
 */
export class ReleaseChanged extends Error { override name = 'ReleaseChanged'; }
/** An error in a word or two: the counts line goes in public files, where an address or a key name has no place. */
export const why = (error: unknown): string => String((error as { code?: unknown })?.code ?? (error as Error)?.name ?? 'error').replace(/[^\w-]/g, '').slice(0, 40);

export const statusOf = (error: unknown): number | undefined => (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
/** The disk's own errors: another try at R2 can't mend them. */
export const isDiskError = (error: unknown): boolean => ['ENOSPC', 'EDQUOT', 'EIO', 'EMFILE'].includes(String((error as { code?: unknown } | null)?.code));
/** Worth another try: anything but a missing file, a refusal or a full disk. */
const passing = (error: unknown): boolean => { const status = statusOf(error); return !isDiskError(error) && !(status && status >= 400 && status < 500 && status !== 408 && status !== 429); };

const MCP_END = releaseMcpPrefix('').slice(releasePrefixOf({ releaseId: '' }).length);
const FOLDERS = [releaseMcpPrefix, releaseAgenciesPrefix].map(folder => new RegExp(`^${folder('[^/]+')}(?=/)`));
/**
 * CIV-7961: the table of what each date runs is written after the rebuild's manifest, by a step of its own (mcp/releaseServiceDates.ts). So it is no
 * part of the build that manifest finished: judged with it, every whole build looked half done. It is never kept or listed, and storage is asked for it.
 */
const isDatesTable = (key: string): boolean => key.endsWith(`${MCP_END}/${splitPaths.serviceDates}`);
/** The release folder a key is in (its MCP files or its agencies' files): the only files kept. All are on the public address already. */
export const releaseFolderOf = (key: string): string | null => (isDatesTable(key) ? null : FOLDERS.map(rule => rule.exec(key)?.[0]).find(Boolean) ?? null);
const isMcp = (folder: string): boolean => folder.endsWith(MCP_END);
/** The file written after everything in a folder: its time names the build a list is of. Null for the timetables, which have none. */
const markerOf = (folder: string): string | null => {
  if (folder === TIMETABLES) return null;
  return isMcp(folder) ? `${folder}/${splitPaths.manifest}` : `${releasePrefixOf({ releaseId: folder.split('/').at(-2)! })}/manifest.json`;
};

/** An ETag that is the file's MD5; null for a file sent in several pieces. */
const md5Of = (etag: string | null | undefined): string | null => listedHash({ size: null, etag: etag?.replace(/"/g, '') });

export interface KeptFile extends StoredObject { file: string; size: number }
interface Entry { key: string; md5: string; ContentType?: string; ContentEncoding?: string }
/** An earlier job's files: `load` puts them in the folder it is given; `size` is what they take packed. */
export interface Part { size: number; load(into: string): Promise<void> }
/** Dry runs' copies, newest first, up to the first whole one: each passes on what it was given, so an older one adds nothing. A run of a few agencies leaves a small one. */
export function upToWhole<T extends { size: number }>(newestFirst: readonly T[]): T[] {
  const most = Math.max(0, ...newestFirst.map(p => p.size));
  return newestFirst.slice(0, newestFirst.findIndex(p => p.size * 2 >= most) + 1);
}

/** Whether the live release reads an agency file from this very folder: a folder it takes one agency from still lists every agency it once held. */
function readFromHere(pointer: AgencyFilePointer, key: string): boolean {
  const name = basename(key), slug = agencySlugOfFile(name);
  return !!slug && agencyFileKey(pointer, slug, name.slice(slug.length, -'.json'.length)) === key;
}

const isTimetable = (key: string): boolean => key.endsWith(`${TIMETABLE_SUFFIX}.json`);
/**
 * CIV-7771: the agencies a list of agency files names, and whether each has as many files as the next, as every release's do. A list
 * cut short, or missing a line, isn't even. Timetables aren't counted: an agency can have none.
 */
export function agenciesListed(keys: Iterable<string>): { slugs: ReadonlySet<string>; even: boolean } {
  const files = new Map<string, number>();
  for (const key of keys) { const slug = isTimetable(key) ? null : agencySlugOfFile(basename(key)); if (slug) files.set(slug, (files.get(slug) ?? 0) + 1); }
  return { slugs: new Set(files.keys()), even: new Set(files.values()).size <= 1 };
}

export interface Listed { etag: string; written: number }

export interface CopySource {
  /** Holds `new` and `new-timetables` (what this job read), `shared` (what earlier jobs did) and `lists` (the folders it listed). */
  dir: string;
  /** The agencies whose timetables may be kept: the public ones. */
  publicSlugs?: ReadonlySet<string>;
  /** Every key in a folder with its ETag and when it was last written, as R2 has it now. */
  list(folder: string): Promise<Map<string, Listed>>;
  /** When a file was last written; null when it isn't there. */
  written(key: string): Promise<string | null>;
  /** The list an earlier job kept under this name (listName), as it was written; null when there is none. */
  kept?(name: string): Promise<string | null>;
  /** Earlier jobs' files under one name (SHARED_FILES, DRY_RUN_FILES or SHARED_TIMETABLES), newest first. */
  parts(name: string): Promise<Part[]>;
  /** Saves a whole file from R2. */
  download(key: string, to: string): Promise<StoredObject>;
  /** The live release's MCP folder: the one the morning deploy rebuilds. */
  live(): Promise<string>;
  /** Free disk, in bytes. */
  room(): number;
  now?(): number;
  waitMs?: number;
  waitAllMs?: number;
  retryMs?: number;
  /** Reads of one folder before its listing and the shared files are fetched. */
  listAfter?: number;
  /** CIV-7818: what this job leaves is a whole copy: the earlier jobs' files the live release still uses go with those it read. */
  carry?: boolean;
  /** The live release's pointer, for `carry`. Without it every file the folders list is passed on. */
  pointer?(): Promise<AgencyFilePointer>;
}

export function releaseCopy({ dir, publicSlugs = new Set(), list, written, kept: keptText = async () => null, parts, download, live, room, now = Date.now, waitMs = WAIT_MS, waitAllMs = WAIT_ALL_MS, retryMs = RETRY_READ_MS, listAfter = LIST_AFTER, carry = false, pointer }: CopySource) {
  const own = join(dir, 'new'), ownTimetables = join(dir, 'new-timetables'), shared = join(dir, 'shared'), lists = join(dir, 'lists');
  /** The folder a kept file belongs to; null for one that is never kept. */
  const folderOf = (key: string): string | null => releaseFolderOf(key) ?? (publicSlugs.has(timetableSlug(key) ?? '') ? TIMETABLES : null);
  for (const d of [own, ownTimetables, shared, lists]) mkdirSync(d, { recursive: true });
  const index = new Map<string, KeptFile>(); // by key and MD5
  const packs = new Map<string, KeptFile>(), pending = new Map<string, Promise<KeptFile | null>>(), checked = new Set<string>();
  const at = (key: string, md5: string) => `${key}\n${md5}`;
  let answered = 0, ownAgain = 0, downloads = 0, loads = 0, stopped: string | null = null;
  const problems = new Map<string, number>(), retried = new Map<string, number>();
  const problem = (text: string) => { problems.set(text, (problems.get(text) ?? 0) + 1); };

  function readIndexes(from: string) {
    for (const name of readdirSync(from).filter(n => /^index-.*\.jsonl$/.test(n))) {
      for (const line of readFileSync(join(from, name), 'utf8').split('\n')) {
        let e: Entry;
        try { e = JSON.parse(line) as Entry; } catch { continue; } // the blank last line, or one cut short
        const file = md5Of(e.md5) && join(from, e.md5);
        if (!file || !folderOf(e.key) || !existsSync(file) || index.has(at(e.key, e.md5))) continue;
        index.set(at(e.key, e.md5), { file, size: statSync(file).size, ETag: `"${e.md5}"`, ContentType: e.ContentType, ContentEncoding: e.ContentEncoding });
      }
    }
  }

  const carried = new Set<string>();
  let livePointer: Promise<AgencyFilePointer | null> | undefined;
  /**
   * Puts the earlier jobs' files a folder still lists beside this job's own, in carried.jsonl (cloud-job-share.sh packs both). Of a
   * release's agency files, only those the live release reads there: on December 30 six agencies' files brought 4,384 others along (CIV-7773).
   */
  async function carryOn(folder: string, etags: Map<string, string>): Promise<void> {
    const live = isMcp(folder) || !pointer ? null : await (livePointer ??= pointer().catch(error => { problem(`the live release not read (${why(error)}), so old files were passed on too`); return null; }));
    for (const [key, etag] of etags) {
      if (live && !readFromHere(live, key)) continue;
      const md5 = md5Of(etag), kept = md5 && index.get(at(key, md5));
      if (!md5 || !kept || kept.file.startsWith(own) || carried.has(at(key, md5))) continue;
      try {
        if (!existsSync(join(own, md5))) linkSync(kept.file, join(own, md5));
        appendFileSync(join(own, 'carried.jsonl'), `${JSON.stringify({ key, md5, ContentType: kept.ContentType, ContentEncoding: kept.ContentEncoding } satisfies Entry)}\n`);
        carried.add(at(key, md5));
      } catch (error) { problem(`an earlier job's files not passed on (${why(error)})`); return; }
    }
  }

  const waiting = new Map<string, Promise<Part[]>>();
  let turn: Promise<void> = Promise.resolve();
  /** Fetches earlier jobs' files, newest first, until the folder is covered. One folder at a time. */
  function cover(folder: string, etags: Map<string, string>): Promise<void> {
    turn = turn.then(async () => {
      const names = folder === TIMETABLES ? [SHARED_TIMETABLES] : isMcp(folder) ? [SHARED_FILES] : [DRY_RUN_FILES, SHARED_FILES];
      const covered = () => [...etags].filter(([key, etag]) => index.has(at(key, md5Of(etag) ?? ''))).length >= etags.size * COVERED;
      for (const name of names) {
        if (covered()) break;
        const asked = waiting.get(name) ?? parts(name).then(all => all.slice(0, MOST_PARTS));
        waiting.set(name, asked);
        await asked.then(left => fetchParts(left, covered)).catch(error => problem(`earlier jobs' files not found (${why(error)})`));
      }
      if (carry && folder !== TIMETABLES) await carryOn(folder, etags);
    }).catch(error => problem(`earlier jobs' files not used (${why(error)})`));
    return turn;
  }
  async function fetchParts(left: Part[], covered: () => boolean): Promise<void> {
    while (left.length && !covered()) {
      const part = left.shift()!;
      if (room() < KEEP_FREE + part.size * (1 + UNPACKED)) { problem("no room for an earlier job's files"); continue; }
      // Its own folder, so a later one never rewrites a file already checked.
      const into = join(shared, String(loads++));
      mkdirSync(into);
      try {
        await part.load(into);
        readIndexes(into);
      } catch (error) {
        problem(`an earlier job's files not read (${why(error)})`);
        rmSync(into, { recursive: true, force: true });
      }
    }
  }

  interface Folder {
    reads: number; stamp?: string | null; checkedAt: number;
    /** What this job has been given, by ETag. */
    served: Map<string, string>;
    /** Timetables read from R2 itself, with when: newer than a listing asked for before that. */
    direct: Map<string, { etag: string; at: number }>;
    /** The newest listing that arrived, the one being asked for, and when earlier jobs' files for it are at hand. */
    now: Map<string, string> | null;
    /** When the timetables' last good listing was asked for: past MCP_FILE_CACHE_SECONDS it says nothing about what is there now. */
    listedAt: number;
    /** The listing is of a whole release's agency files, which never change: a file not in it doesn't exist. */
    all: boolean; listing: Promise<void> | null; ready: Promise<void>;
    /** With `all`: the agencies on the listing, and whether it looks whole (agenciesListed). */
    agencies: ReturnType<typeof agenciesListed> | null;
    /** Files storage said it doesn't have: with `all` it is asked for each only once. */
    gone: Set<string>;
    /** When this folder's reads began to wait; null while nothing is being waited for. */
    waitingSince: number | null;
    /** Whether a read has already gone to storage because this wait took too long. */
    late: boolean;
  }
  const folders = new Map<string, Folder>();
  const folderAt = (folder: string): Folder => {
    const f = folders.get(folder) ?? { reads: 0, checkedAt: 0, served: new Map(), direct: new Map(), now: null, listedAt: 0, all: false, listing: null, ready: Promise.resolve(), agencies: null, gone: new Set(), waitingSince: null, late: false };
    folders.set(folder, f);
    return f;
  };
  const REWRITTEN = "the release's files were rewritten while this job ran, so its figures would mix old and new files. Run it again";
  const UNFINISHED = "a rebuild of the release's MCP files is under way or stopped before its end, so its files are part old and part new. Run it again once a rebuild has finished";

  const SHORT = "a file missing from a release's list was in storage, so the list was made again";
  /** Notes that a listing is of all a release's agency files, or isn't. One that looks short is said: files not on it are asked of storage. */
  function wholeList(f: Folder, etags: Map<string, string>, all: boolean): void {
    f.agencies = all ? agenciesListed(etags.keys()) : null;
    if (f.agencies && !f.agencies.even) problem("a release's list has more files for some agencies than for others, so storage was asked for those not on it");
    f.all = all;
  }
  /**
   * Whether a file not on a whole release's list can be answered as missing without asking storage: storage said so already, or its
   * agency is on an even list. A whole agency, or a timetable, that the list doesn't have is asked for once (CIV-7771).
   */
  const neverMade = (key: string, f: Folder): boolean => f.gone.has(key) || (!!f.agencies?.even && !isTimetable(key) && f.agencies.slugs.has(agencySlugOfFile(basename(key)) ?? ''));

  /** The list an earlier job kept of this same build, or null. One that can't be read, or isn't what its name says, isn't used. */
  async function keptList(folder: string, stamp: string): Promise<Map<string, string> | null> {
    try {
      const text = await keptText(listName(folder, stamp));
      if (text === null) return null;
      const { folder: of, stamp: at, etags } = JSON.parse(text) as { folder?: string; stamp?: string; etags?: Array<[string, string]> };
      const files = new Map(etags);
      if (of !== folder || at !== stamp || !(isMcp(folder) ? files.has(splitPaths.manifest) : files.size)) throw Object.assign(new Error(), { name: 'WrongList' });
      return new Map([...files].map(([name, etag]) => [`${folder}/${name}`, etag]));
    } catch (error) { problem(`an earlier job's list not read (${why(error)})`); return null; }
  }
  /** Keeps a list for later jobs, under its whole name only once it is all there. */
  function keepList(folder: string, stamp: string, etags: Map<string, string>): void {
    const file = join(lists, `${listName(folder, stamp)}.json`);
    try {
      writeFileSync(`${file}.part`, JSON.stringify({ folder, stamp, etags: [...etags].map(([key, etag]) => [key.slice(folder.length + 1), etag]) }));
      renameSync(`${file}.part`, file);
    } catch (error) { problem(`the list not kept (${why(error)})`); }
  }

  /**
   * Finds what the folder holds: from the list an earlier job kept of this build, else (`fresh`, or none kept) from R2. Stops the
   * job unless that is one whole build, and every file it was given is part of it. A kept list is of a whole build, but doesn't
   * show that a newer one is under way: the job then works from the last whole one, and stops at the first newer file it meets.
   */
  async function relist(folder: string, f: Folder, fresh: boolean): Promise<void> {
    if (folder === TIMETABLES) {
      const from = now(), listed = new Map([...await list(folder)].filter(([key]) => folderOf(key)).map(([key, file]) => [key, file.etag]));
      for (const [key, read] of f.direct) if (read.at >= from) listed.set(key, read.etag);
      f.now = listed;
      f.listedAt = from;
      f.ready = cover(folder, listed);
      return;
    }
    const stamp = await written(markerOf(folder)!);
    let same = stamp !== null && !fresh ? await keptList(folder, stamp) : null;
    // A release's agency files never change, so one this job was given that the list hasn't shows the list lost it (CIV-7771).
    if (same && !isMcp(folder) && [...f.served.keys()].some(key => !same!.has(key))) { problem(SHORT); same = null; }
    if (same) {
      f.now = same;
      wholeList(f, same, !isMcp(folder));
      f.stamp = stamp;
      if ([...f.served].some(([key, etag]) => same.get(key) !== etag)) stopped ??= REWRITTEN;
      if (!stopped) f.ready = cover(folder, same);
      return;
    }
    const files = new Map([...await list(folder)].filter(([key]) => !isDatesTable(key)));
    const etags = new Map([...files].map(([key, file]) => [key, file.etag]));
    if ([...f.served].some(([key, etag]) => etags.get(key) !== etag)) stopped ??= REWRITTEN;
    // A rebuild sends its manifest last (mcp/releaseMcpFiles.ts), so in the live release a file newer than that is from one
    // that hasn't finished. An older release isn't rebuilt, and a rebuild that stopped on its last day says nothing now.
    const manifest = files.get(`${folder}/${splitPaths.manifest}`)?.written;
    const whole = manifest !== undefined && ![...files.values()].some(file => file.written > manifest);
    if (manifest !== undefined && !whole && folder === await live()) stopped ??= UNFINISHED;
    // Kept only as the list of the build its manifest finished: R2 gives one file's time in whole seconds, a list's in thousandths.
    const second = (ms: number) => Math.floor(ms / 1000);
    const finished = isMcp(folder) ? whole && second(manifest) === second(Number(stamp)) : files.size > 0 && [...files.values()].every(file => second(file.written) <= second(Number(stamp)));
    if (stamp !== null && finished) keepList(folder, stamp, etags);
    wholeList(f, etags, !isMcp(folder) && stamp !== null && finished);
    // Last, so a check that couldn't be finished is made again. A file given out meanwhile is held against the new listing in `saw`.
    f.now = etags;
    f.stamp = stamp;
    if ([...f.served].some(([key, etag]) => etags.get(key) !== etag)) stopped ??= REWRITTEN;
    if (!stopped) f.ready = cover(folder, f.now);
  }
  /** What the folder is known to hold; null when nothing good says so, and storage has to be asked. */
  const known = (folder: string, f: Folder): Map<string, string> | null => (folder === TIMETABLES && now() - f.listedAt >= MCP_FILE_CACHE_SECONDS * 1000 ? null : f.now);
  /** Keeps the folder's listing current. Nothing is asked for a job after a few files. */
  function refresh(folder: string, f: Folder, must = false): Promise<void> {
    if (f.reads <= (folder === TIMETABLES ? TIMETABLES_AFTER : listAfter)) return Promise.resolve();
    if (f.listing) return f.listing;
    if (!must && f.checkedAt && now() - f.checkedAt < MCP_FILE_CACHE_SECONDS * 1000) return Promise.resolve();
    f.checkedAt = now();
    // The morning deploy rewrites the live release's MCP files in place, its manifest last. So the manifest is asked for as
    // often as the public address would refresh a file, and a newer one means a new listing.
    return f.listing = (async () => {
      if (!must && f.all) return; // a whole release's agency files never change (CIV-7818)
      const marker = markerOf(folder);
      if (!must && f.now && marker && await written(marker) === f.stamp) return;
      await relist(folder, f, must);
    })().catch(error => {
      problem(`a folder not listed (${why(error)}), so files rewritten meanwhile would not be noticed`);
      f.checkedAt = now() - MCP_FILE_CACHE_SECONDS * 1000 + RETRY_MS;
    }).finally(() => { f.listing = null; });
  }
  /** Waits for a folder's listing and files, within what one read and then all of them may: past that, R2 answers. */
  async function soon(folder: string, f: Folder): Promise<void> {
    const ready = refresh(folder, f).then(() => f.ready), since = f.waitingSince ??= now();
    void ready.then(() => { f.waitingSince = null; f.late = false; });
    const left = Math.min(waitMs, since + waitAllMs - now());
    let timer: NodeJS.Timeout | undefined;
    // Even with no time left, what is ready is used: a settled promise wins over any timer.
    const inTime = await Promise.race([ready.then(() => true), new Promise<boolean>(done => { timer = setTimeout(() => done(false), Math.max(0, left)); })]);
    clearTimeout(timer);
    // Said once for each wait, however many reads it held up.
    if (!inTime && !f.late) { f.late = true; problem("the list or earlier jobs' files took too long, so storage was asked meanwhile"); }
  }
  /** Whether a file is here already by a listing still good, so nothing need be waited for (more of earlier jobs' files may be on their way). */
  const atHand = (key: string, folder: string, f: Folder): boolean => !f.listing && now() - f.checkedAt < MCP_FILE_CACHE_SECONDS * 1000 && index.has(at(key, md5Of(known(folder, f)?.get(key)) ?? ''));
  /** Notes a file the job is about to be given. One that isn't as listed means files are being rewritten. */
  async function saw(key: string, etag: string | null | undefined): Promise<void> {
    const folder = folderOf(key), tag = etag?.replace(/"/g, '');
    if (!folder || !tag || isPackFile(key) || folder === TIMETABLES) return; // a pack's name is its content; timetables change one by one
    const f = folderAt(folder), before = f.served.get(key);
    if (before && before !== tag) stopped ??= REWRITTEN;
    f.served.set(key, tag);
    // With no listing yet, the first one checks everything given before it.
    if (!stopped && f.now && f.now.get(key) !== tag) {
      const short = f.all && !f.now.has(key) ? f.now : null;
      if (short) problem(SHORT);
      await refresh(folder, f, true);
      if (short === f.now) f.now.set(key, tag); // it couldn't be listed again (refresh says so), and this file is the release's own
      if (f.now.get(key) !== tag) stopped ??= REWRITTEN;
    }
    if (stopped) throw new ReleaseChanged(stopped);
  }

  const intact = async (kept: KeptFile): Promise<boolean> => {
    if (checked.has(kept.file)) return true;
    const right = createHash('md5').update(await readFile(kept.file)).digest('hex') === md5Of(kept.ETag);
    if (right) checked.add(kept.file);
    return right;
  };

  /** Files this job read itself, with when: before a listing, one asked for again (a second page load) isn't read from R2 again. */
  const lately = new Map<string, { kept: KeptFile; at: number }>();

  /** One download, or null when its bytes aren't those R2 gave the ETag of. */
  async function fetchOnce(key: string): Promise<KeptFile | null> {
    const part = join(own, `${downloads++}.part`), asked = now();
    try {
      const { ContentLength, ContentType, ContentEncoding, ETag } = await download(key, part), { size } = statSync(part), md5 = md5Of(ETag);
      const kept: KeptFile = { file: part, size, ContentType, ContentEncoding, ETag };
      if ((ContentLength !== undefined && size !== ContentLength) || (md5 && !await intact(kept))) { rmSync(part, { force: true }); return null; }
      const folder = folderOf(key);
      if (md5 && folder) {
        const into = folder === TIMETABLES ? ownTimetables : own;
        kept.file = join(into, md5);
        renameSync(part, kept.file);
        checked.add(kept.file);
        index.set(at(key, md5), kept);
        appendFileSync(join(into, 'index.jsonl'), `${JSON.stringify({ key, md5, ContentType, ContentEncoding } satisfies Entry)}\n`);
        lately.set(key, { kept, at: asked });
        if (folder === TIMETABLES) {
          const f = folderAt(folder);
          f.direct.set(key, { etag: md5, at: asked });
          f.now?.set(key, md5);
        }
      }
      return kept;
    } catch (error) { rmSync(part, { force: true }); throw error; }
  }

  /** A file from R2: a read that breaks off, its body included, is tried again. Wrong bytes are asked for once more, then refused. */
  async function fetched(key: string): Promise<KeptFile> {
    for (let attempt = 1, wrong = 0; ; attempt++) {
      try {
        const got = await fetchOnce(key);
        if (got) return got;
        if (++wrong === 2) throw new WrongBytes('R2 sent other bytes than its ETag, twice');
      } catch (error) {
        if (error instanceof WrongBytes || attempt >= TRIES || !passing(error)) throw error;
        retried.set(why(error), (retried.get(why(error)) ?? 0) + 1);
        await new Promise(done => { setTimeout(done, retryMs * 2 ** (attempt - 1)); });
      }
    }
  }

  async function find(key: string): Promise<KeptFile | null> {
    if (stopped) throw new ReleaseChanged(stopped);
    const mine = packs.get(key);
    if (mine) return mine;
    const folder = folderOf(key), f = folder && folderAt(folder);
    if (f) {
      f.reads++;
      // The MCP asks for the manifest with a 5-second limit, so that one never waits.
      if (key === `${folder}/${splitPaths.manifest}`) void refresh(folder, f); else if (!atHand(key, folder!, f)) await soon(folder, f);
      if (stopped) throw new ReleaseChanged(stopped);
      if (f.all && !f.now!.has(key) && neverMade(key, f)) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
    }
    const listed = f && known(folder!, f), md5 = md5Of(listed?.get(key)), kept = md5 && index.get(at(key, md5));
    let got = kept && await intact(kept).catch(() => false) ? kept : null;
    if (kept && !got) problem("an earlier job's file damaged, so read from storage");
    const again = f && !listed && lately.get(key);
    if (got) { if (got.file.startsWith(own)) ownAgain++; else answered++; }
    else if (again && now() - again.at < MCP_FILE_CACHE_SECONDS * 1000 && await intact(again.kept).catch(() => false)) { got = again.kept; ownAgain++; }
    else {
      if (room() < KEEP_FREE) { problem('no room to keep more files'); return null; }
      got = await fetched(key).catch(error => { if (statusOf(error) === 404) f?.gone.add(key); throw error; });
    }
    await saw(key, got.ETag);
    // A pack's name is its content (CIV-6257), so this job's own copy of one is good for as long as it runs.
    if (isPackFile(key)) packs.set(key, got);
    return got;
  }

  return {
    /**
     * A whole file, from the copy where R2 still has the same one, else from R2 and kept. Reads made together share one.
     * Null when there's no room to keep it: the caller streams it from R2, and says so to `saw`.
     */
    file(key: string): Promise<KeptFile | null> {
      let copy = pending.get(key);
      if (!copy) {
        copy = find(key).finally(() => pending.delete(key));
        pending.set(key, copy);
      }
      return copy;
    },
    saw,
    /** Whether a file is one this keeps. */
    keeps: (key: string): boolean => folderOf(key) !== null,
    /**
     * How many files came from earlier jobs instead of R2, how many from this job's own reads, how many timetables were asked for
     * (what TIMETABLES_AFTER is judged by), how many earlier jobs' files were fetched and the disk left after them, why the job must stop, what went wrong, and the reads tried again by reason.
     */
    counts: () => ({ answered, ownAgain, timetables: folders.get(TIMETABLES)?.reads ?? 0, handOvers: loads, free: loads ? room() : 0, stopped, retried: [...retried], problems: [...problems].map(([text, times]) => (times > 1 ? `${text}, ${times} times` : text)) }),
  };
}
