/**
 * CIV-7328: one shared copy of each test rebuild's files. Every chat used to download its own (about 3.6 GB each), and
 * nothing cleared them: 280 GB of them filled the Mac on December 24, 2026. dry-run-files.ts is the command.
 *
 * Under the shared folder, each run has <run id>/<agencies|days|report|compare>-<side>/…, plus three files of its own:
 * `.files` lists every file the command saved, `.used` is touched on each use, and `.keep` names the Linear items that
 * still need the run. Clearing removes only what `.files` lists, so a script or note someone left there stays.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';

export const UNREAD_DAYS = 2;
const DAY_MS = 86_400_000;
const [FILES, USED, KEEP] = ['.files', '.used', '.keep'];

export interface ZipFile { name: string; method: number; crc: number; packed: number; size: number; offset: number; end: number }
/** Reads bytes [from, to) of the zip, wherever it is. */
export type ReadRange = (from: number, to: number) => Promise<Buffer>;

/** The zip's list of files, read from its end without downloading the rest. */
export async function zipListing(read: ReadRange, total: number): Promise<ZipFile[]> {
  const tail = await read(Math.max(0, total - 65_557), total);
  const at = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (at < 0) throw new Error('The download is not a zip.');
  const [count, length, start] = [tail.readUInt16LE(at + 10), tail.readUInt32LE(at + 12), tail.readUInt32LE(at + 16)];
  if (count === 0xffff || start === 0xffffffff) throw new Error('This zip is over 4 GB or 65,535 files, which dry-run-files cannot read in parts.');
  const list = await read(start, start + length);
  const out: ZipFile[] = [];
  for (let p = 0; p < list.length;) {
    if (list.readUInt32LE(p) !== 0x02014b50) throw new Error("The zip's list of files is damaged.");
    const [nameLength, extra, comment] = [list.readUInt16LE(p + 28), list.readUInt16LE(p + 30), list.readUInt16LE(p + 32)];
    out.push({ name: list.toString('utf8', p + 46, p + 46 + nameLength), method: list.readUInt16LE(p + 10), crc: list.readUInt32LE(p + 16),
      packed: list.readUInt32LE(p + 20), size: list.readUInt32LE(p + 24), offset: list.readUInt32LE(p + 42), end: start });
    p += 46 + nameLength + extra + comment;
  }
  if (out.length !== count) throw new Error("The zip's list of files is damaged.");
  out.sort((a, b) => a.offset - b.offset);
  out.forEach((f, i) => { f.end = out[i + 1]?.offset ?? start; });
  return out.filter(f => !f.name.endsWith('/'));
}

/**
 * What was asked for and isn't there, in words; empty when all of it is. An agency with files on one side only is new or
 * gone, so that alone is no fault. One with no file anywhere is most likely mistyped.
 */
export function notFound(only: readonly string[], side: string | undefined, found: readonly { part: string; files: readonly ZipFile[] }[]): string[] {
  const out = only.filter(s => !found.some(f => /^(?:agencies|days)(?:-|$)/.test(f.part) && filesOf(f.files, [s]).length)).map(s => `No file for ${s} in any of these: check the name.`);
  if (side) return out;
  for (const what of new Set(found.map(f => f.part.replace(/-(?:base|change)$/, '')))) {
    const [base, change] = ['base', 'change'].map(s => found.some(f => f.part === `${what}-${s}`));
    if (base !== change) out.push(`Only the ${base ? 'base' : 'change'} side of the ${what} files is there: the other build failed or is still running. To read this side alone, ask for --side=${base ? 'base' : 'change'}.`);
  }
  return out;
}

/** One file's own bytes, from the piece of the zip that holds it. Throws when they don't match the zip's checksum. */
export function unpackFile(f: ZipFile, piece: Buffer): Buffer {
  if (piece.readUInt32LE(0) !== 0x04034b50) throw new Error(`${f.name}: the download is damaged.`);
  const start = 30 + piece.readUInt16LE(26) + piece.readUInt16LE(28);
  const packed = piece.subarray(start, start + f.packed);
  if (f.method !== 0 && f.method !== 8) throw new Error(`${f.name}: packed in a way dry-run-files cannot read (${f.method}).`);
  const out = f.method === 0 ? packed : inflateRawSync(packed);
  if (out.length !== f.size || crc32(out) !== f.crc) throw new Error(`${f.name}: the download is damaged.`);
  return out;
}

/** The files of the asked-for agencies: ttc.json, stops-meta/ttc-stops-meta.json, ttc-day-sunday.json, never another agency's whose name starts the same. */
export const filesOf = (all: readonly ZipFile[], slugs: readonly string[]): ZipFile[] => {
  const slugOf = (name: string) => name.split('/').at(-1)!.replace(/\..*$/, '').replace(/-(?:day-(?:weekday|saturday|sunday|shared)|sections|stop-edges|stops-meta|stretches)$/, '');
  return all.filter(f => slugs.includes(slugOf(f.name)));
};

/** Neighbouring files fetched in one go, up to about 16 MB at a time. */
export function fetchGroups(files: readonly ZipFile[], most = 16_000_000): ZipFile[][] {
  const out: ZipFile[][] = [];
  for (const f of files) {
    const last = out.at(-1);
    if (last && last.at(-1)!.end === f.offset && f.end - last[0].offset <= most) last.push(f);
    else out.push([f]);
  }
  return out;
}

export const runFolder = (root: string, run: string): string => {
  if (!/^\d+$/.test(run)) throw new Error(`Not a run id: ${run}`);
  return join(root, run);
};
const touch = (file: string, at: Date): void => { if (!existsSync(file)) writeFileSync(file, ''); utimesSync(file, at, at); };

/** Marks a run as in use now, so no clear-up takes it for the next two days. */
export function markUsed(root: string, run: string, now = new Date()): void {
  mkdirSync(runFolder(root, run), { recursive: true });
  touch(join(runFolder(root, run), USED), now);
}

/** Whether the saved copy is this file: a run started again under its number makes new files with the old names (CIV-7801). */
const isSaved = (path: string, f: ZipFile): boolean => statSync(path, { throwIfNoEntry: false })?.size === f.size && crc32(readFileSync(path)) === f.crc;

/** GitHub's saved files for a run, the newest of each name: a run started again can leave its first try's in the list. */
export const newestOfEach = <T extends { id: number; name: string }>(saved: readonly T[]): T[] =>
  saved.filter(a => !saved.some(b => b.name === a.name && b.id > a.id));

/**
 * Saves the files not there yet, or there from an earlier try of the run, and returns how many. Each is written beside its
 * place and moved in whole, so another chat never reads half a file. Its last-read time is set just before its written time:
 * the Mac then notes the next read.
 */
export async function saveFiles(root: string, run: string, part: string, files: readonly ZipFile[], read: ReadRange): Promise<number> {
  const folder = runFolder(root, run);
  const wanted = files.filter(f => !isSaved(join(folder, part, f.name), f));
  const groups = fetchGroups(wanted);
  const next = async (): Promise<void> => {
    for (let g = groups.shift(); g; g = groups.shift()) {
      const from = g[0].offset;
      const bytes = await read(from, g.at(-1)!.end);
      for (const f of g) {
        const to = resolve(folder, part, f.name);
        if (!to.startsWith(resolve(folder, part) + sep)) throw new Error(`${f.name}: not a safe file name.`);
        mkdirSync(dirname(to), { recursive: true });
        appendFileSync(join(folder, FILES), `${part}/${f.name}\n`);
        const half = `${to}.${process.pid}.part`;
        writeFileSync(half, unpackFile(f, bytes.subarray(f.offset - from, f.end - from)));
        rearm(half);
        renameSync(half, to);
      }
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  return wanted.length;
}

/** The Mac notes a read only on a file last read before it was written, so that is how each one is left. */
function rearm(file: string): void {
  const { mtime } = statSync(file);
  utimesSync(file, new Date(mtime.getTime() - 60_000), mtime);
}

const listed = (folder: string): string[] =>
  existsSync(join(folder, FILES)) ? [...new Set(readFileSync(join(folder, FILES), 'utf8').split('\n').filter(Boolean))].filter(f => resolve(folder, f).startsWith(resolve(folder) + sep)) : [];
const keptFor = (folder: string): string[] =>
  existsSync(join(folder, KEEP)) ? [...new Set(readFileSync(join(folder, KEEP), 'utf8').split('\n').filter(Boolean))] : [];

/** Adds an item to a run's keep note. */
export function keepRun(root: string, run: string, item: string): void {
  if (!/^[A-Z]+-\d+$/.test(item)) throw new Error(`A keep note names a Linear item, such as CIV-1234, not ${item}`);
  const folder = runFolder(root, run);
  if (!existsSync(join(folder, FILES))) throw new Error(`No files of run ${run} are here to keep.`);
  if (!keptFor(folder).includes(item)) appendFileSync(join(folder, KEEP), `${item}\n`);
}

export interface SharedRun { run: string; lastUsed: Date; keep: string[]; bytes: number }

/** Every run this command saved, with when it was last read. A folder without the command's own list is never one. */
export function sharedRuns(root: string): SharedRun[] {
  if (!existsSync(root)) return [];
  return readdirSync(root).filter(run => /^\d+$/.test(run) && existsSync(join(root, run, FILES)) && existsSync(join(root, run, USED))).map(run => {
    const folder = join(root, run);
    let last = statSync(join(folder, USED)).mtimeMs;
    let bytes = 0;
    for (const f of listed(folder)) {
      const s = statSync(join(folder, f), { throwIfNoEntry: false });
      if (!s?.isFile()) continue;
      bytes += s.size;
      if (s.atimeMs <= s.mtimeMs) continue;
      last = Math.max(last, s.atimeMs);
      rearm(join(folder, f));
    }
    touch(join(folder, USED), new Date(last));
    return { run, lastUsed: new Date(last), keep: keptFor(folder), bytes };
  });
}

/** Removes a run's saved files and the folders that leaves empty. Returns what else was in there, which stays. */
export function clearRun(root: string, run: string): string[] {
  const folder = runFolder(root, run);
  for (const f of listed(folder)) rmSync(join(folder, f), { force: true });
  for (const f of [FILES, USED, KEEP]) rmSync(join(folder, f), { force: true });
  const left: string[] = [];
  const empty = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) empty(join(dir, e.name));
      else if (/\.\d+\.part$/.test(e.name)) rmSync(join(dir, e.name), { force: true }); // a download that was stopped halfway
      else left.push(join(dir, e.name).slice(folder.length + 1));
    }
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  };
  empty(folder);
  return left;
}

/** Whether each item is still open; null when Linear couldn't be asked. */
export type OpenItems = (items: string[]) => Promise<ReadonlyMap<string, boolean> | null>;

/**
 * Fetches first and clears afterwards: a run asked for again after two days counts as used, and GitHub may no longer have
 * its files. A failed fetch clears too, or a full disk would fail every fetch and never be cleared.
 */
export async function fetchThenClear(fetchRun: () => Promise<void>, clear: () => Promise<void>): Promise<void> {
  try { await fetchRun(); } finally { await clear(); }
}

/** Clears each run nobody has read for two days, unless its keep note names an item that is open, or can't be checked. */
export async function clearUnread(root: string, isOpen: OpenItems, now = new Date()): Promise<{ cleared: SharedRun[]; kept: SharedRun[]; left: string[] }> {
  const old = sharedRuns(root).filter(r => now.getTime() - r.lastUsed.getTime() > UNREAD_DAYS * DAY_MS);
  const items = [...new Set(old.flatMap(r => r.keep))];
  const open = items.length ? await isOpen(items) : new Map<string, boolean>();
  const kept = old.filter(r => r.keep.some(i => open?.get(i) !== false));
  const cleared = old.filter(r => !kept.includes(r));
  const left = cleared.flatMap(r => clearRun(root, r.run).map(f => `${r.run}/${f}`));
  return { cleared, kept, left };
}
