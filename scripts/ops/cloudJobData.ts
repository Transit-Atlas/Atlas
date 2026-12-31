/** CIV-6880: what cloud-job-data.ts answers, apart from the R2 call itself. */
import { existsSync, readFileSync } from 'node:fs';
import { agencySlugOfFile } from '../../shared/agencyReuse.js';
import { kindOf } from '../../shared/count-reads.mjs';
import { isPackFile } from '../../shared/mcpSplitStore.js';
import { RELEASE_POINTER_KEY } from '../../shared/rules/paths.js';

/** The bucket key a request asks for; null for anything but a plain read of one file. */
export function publicDataKey(method: string | undefined, url: string | undefined): string | null {
  if (method !== 'GET' && method !== 'HEAD') return null;
  const key = decodeURIComponent(new URL(url ?? '/', 'http://localhost').pathname).slice(1);
  return key === '' ? null : key;
}

/**
 * CIV-8076: a job reads one release to its end: the pointer it began with, which cloud-count.sh puts in `file`. A new release going live
 * mid-count cost six split jobs their results. `?live` asks which release is live now. Null: ask storage.
 */
export function pinnedPointer(file: string | undefined, key: string, url: string | undefined): Buffer | null {
  if (!file || key !== RELEASE_POINTER_KEY || new URL(url ?? '/', 'http://localhost').searchParams.has('live') || !existsSync(file)) return null;
  return readFileSync(file);
}

export interface StoredObject { ContentLength?: number; ContentRange?: string; ContentType?: string; ContentEncoding?: string; ETag?: string }

/** The answer's status and headers: a part of a file (map tiles are read in ranges) is a 206, as the public address gives it. */
export function publicDataAnswer(object: StoredObject): { status: number; headers: Record<string, string> } {
  const headers: Record<string, string> = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes' };
  const set = (name: string, value: string | number | undefined) => { if (value !== undefined) headers[name] = String(value); };
  set('content-length', object.ContentLength);
  set('content-range', object.ContentRange);
  set('content-type', object.ContentType);
  set('content-encoding', object.ContentEncoding);
  set('etag', object.ETag);
  return { status: object.ContentRange ? 206 : 200, headers };
}

/** Files whose names hold no agency's. */
const NO_AGENCY = /^atlas\/(?:release\.json|releases\/release-[a-z0-9]+\/(?:(?:mcp\/)?manifest\.json|atlas(?:-overview)?\.pmtiles))$/;
/** CIV-7771: a file's name as a public log may give it: whole when it names a public agency or none, else only its kind. */
export function publicName(key: string, publicSlugs: ReadonlySet<string>): string {
  const names = key.split('/').flatMap(part => [part, agencySlugOfFile(part) ?? '']);
  return names.some(name => publicSlugs.has(name)) || NO_AGENCY.test(key) ? key.replace(/[^\w./%-]/g, '').slice(0, 150) : `a file of kind '${kindOf(key)}'`;
}

/** The start of that line, for the daily check to add up (namedReaders.ts, CIV-7818): the reads, and their kinds and the listings where it says them. */
export const CHAT_JOB_READS = /^(?:Storage reads for the files served to this job|R2 reads by this job): (\d+)(?: \(([^)]*)\))?(?:, and (\d+) listings)?\./;
/**
 * CIV-6370: the line a cloud job's log ends with, so a day of heavy R2 reads can be traced to its jobs. CIV-7901: it said "R2 reads by
 * this job", which read as the job's total; branches from before December 29 still say that, so CHAT_JOB_READS takes both.
 */
export function jobReadsText(reads: number, lists = 0, copy: { answered: number; ownAgain?: number; timetables?: number; handOvers?: number; free?: number; stopped: string | null; problems: readonly string[]; retried?: ReadonlyArray<readonly [why: string, times: number]> } = { answered: 0, stopped: null, problems: [] },
  failed: ReadonlyArray<readonly [key: string, why: string]> = [], tiles: { answered: number; problems: readonly string[] } = { answered: 0, problems: [] }, own: { kinds: Readonly<Record<string, number>>; again: number } = { kinds: {}, again: 0 }): string {
  const problems = [...copy.problems, ...tiles.problems], by = Object.entries(own.kinds).sort((a, b) => b[1] - a[1]).map(([kind, n]) => `${kind} ${n}`).join(', ');
  return `Storage reads for the files served to this job: ${reads}${by && ` (${by})`}, and ${lists} listings. What its scripts read themselves is on their own lines. From earlier jobs' copy instead: ${copy.answered} files.${
    copy.ownAgain ? ` From what it had already read itself: ${copy.ownAgain} files.` : ''}${
    copy.timetables ? ` Timetables asked for: ${copy.timetables}.` : ''}${
    copy.handOvers ? ` Earlier jobs' copies fetched: ${copy.handOvers}, with ${Math.floor((copy.free ?? 0) / 1e9)} GB of disk left.` : ''}${
    tiles.answered ? ` From its own map tile files: ${tiles.answered} parts.` : ''}${
    own.again ? ` Asked for again and answered from memory: ${own.again} files.` : ''}${
    problems.length ? ` The copy was not used for everything: ${problems.join('; ')}.` : ''}${
    copy.retried?.length ? ` Reads tried again: ${copy.retried.map(([why, times]) => `${times} (${why})`).join(', ')}.` : ''}${
    failed.length ? ` Reads that failed: ${failed.length} (${failed.slice(0, 5).map(([key, why]) => `${key}, ${why}`).join('; ')}${failed.length > 5 ? '; and more' : ''}).` : ''}${
    copy.stopped ? ` STOPPED: ${copy.stopped}.` : ''}\n`;
}

/** The part of a pack file a request asks for (`bytes=10-21`, as shared/mcpSplitStore.ts asks); null for any other read, which goes to R2 as asked. */
export function packPart(key: string, range: string | undefined): { from: number; to: number } | null {
  return isPackFile(key) ? plainRange(range) : null;
}

/** The part a plain `bytes=10-21` asks for; null for any other. */
export function plainRange(range: string | undefined): { from: number; to: number } | null {
  const m = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
  return m && Number(m[1]) <= Number(m[2]) ? { from: Number(m[1]), to: Number(m[2]) } : null;
}

/** The answer's headers for a part of a kept pack, as R2 gives them; null when the pack ends before the part starts. */
export function keptPart(object: StoredObject & { size: number }, part: { from: number; to: number }): { to: number; answer: ReturnType<typeof publicDataAnswer> } | null {
  if (part.from >= object.size) return null;
  const to = Math.min(part.to, object.size - 1);
  return { to, answer: publicDataAnswer({ ...object, ContentLength: to - part.from + 1, ContentRange: `bytes ${part.from}-${to}/${object.size}` }) };
}
