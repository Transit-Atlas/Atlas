/**
 * CIV-7824: one file for a finished UTC day of an agency's Live recordings, beside the hourly packs. The recorder compresses each
 * half-minute by itself, though it is nearly the same as the one before; an hour compressed together came out about five times
 * smaller (13 agencies, one hour on December 28, 2026). A reader then also makes one read a day, not 24.
 *
 * Format: "ALD1", a 4-byte big-endian header length, the first 16 bytes of the header's SHA-256, the header (JSON), then each hour that has recordings: the hour's snapshots as
 * text in a pack's own framing (shared/liveArchivePack.ts), compressed with zstd, whose checksum refuses damaged bytes. The text is
 * exactly what the recorder stored; only its own gzip wrapping is gone.
 */
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { constants, gunzipSync, zstdCompress, zstdDecompress } from 'node:zlib';
import { packFrames, dayHours, unpackFrames } from '../../shared/liveArchivePack';

/** A folder of its own: no delete rule covers it (LIVE_RAW_PREFIXES). */
export const LIVE_DAY_PREFIX = 'day-files/';
export const liveDayKey = (slug: string, day: string): string => `${LIVE_DAY_PREFIX}${slug}/${day}.bin`;

const MAGIC = 'ALD1', SUM = 16, HEAD = 8 + SUM;
const headerSum = (header: Uint8Array): Buffer => createHash('sha256').update(header).digest().subarray(0, SUM);
/** Level 19 took 49 seconds for a TTC hour and level 9 two, for a file a quarter bigger: a cloud job's time is free, storage isn't. */
const LEVEL = 19;
/** 128 MB, enough to look back over a whole hour; also the most Node unpacks without being told. */
const WINDOW_LOG = 27;
/** Hours packed at once: a runner's cores, and Node's own limit. */
const AT_ONCE = 4;
const compress = promisify(zstdCompress), decompress = promisify(zstdDecompress);

interface Header { slug: string; day: string; hours: Array<[startSec: number, snapshots: number, bytes: number]> }

/** A snapshot as the recorder wrote it, without the gzip it is stored in. One whose gzip is broken is kept as stored: a reader counts it as unreadable, as it does from the pack. */
export function snapshotText(stored: Uint8Array): Uint8Array {
  if (stored[0] !== 0x1f || stored[1] !== 0x8b) return stored;
  try { return gunzipSync(stored); } catch { return stored; }
}

/** A whole day's file from each hour's stored snapshots. Throws unless every hour unpacks to exactly what went in. */
export async function makeDayFile(slug: string, day: string, hour: (startSec: number) => Promise<readonly Uint8Array[]>, level = LEVEL): Promise<{ file: Buffer; snapshots: number; packedBefore: number }> {
  const starts = dayHours(day), made = new Array<{ part: Buffer; snapshots: number; before: number } | null>(starts.length).fill(null);
  let next = 0;
  // One hour a core: each is packed by itself, and a TTC hour is about 76 MB of text.
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < starts.length) {
      const i = next++, stored = await hour(starts[i]);
      if (!stored.length) continue;
      const text = packFrames(stored.map(snapshotText));
      const part = await compress(text, { params: { [constants.ZSTD_c_compressionLevel]: level, [constants.ZSTD_c_windowLog]: WINDOW_LOG, [constants.ZSTD_c_enableLongDistanceMatching]: 1, [constants.ZSTD_c_checksumFlag]: 1 } });
      if (!(await decompress(part)).equals(text)) throw new Error('an hour does not unpack to what went in');
      made[i] = { part, snapshots: stored.length, before: stored.reduce((n, b) => n + 4 + b.length, 4) };
    }
  }));
  const hours = made.flatMap((m, i): Header['hours'] => (m ? [[starts[i], m.snapshots, m.part.length]] : [])), whole = made.filter(m => m !== null);
  const snapshots = whole.reduce((n, m) => n + m.snapshots, 0), packedBefore = whole.reduce((n, m) => n + m.before, 0), parts = whole.map(m => m.part);
  const header = Buffer.from(JSON.stringify({ slug, day, hours } satisfies Header)), head = Buffer.alloc(HEAD);
  head.write(MAGIC, 0, 'latin1');
  head.writeUInt32BE(header.length, 4);
  headerSum(header).copy(head, 8);
  return { file: Buffer.concat([head, header, ...parts]), snapshots, packedBefore };
}

/** A day's file, opened: an hour's snapshots, unpacked when asked for. Throws on anything that isn't the whole file of that agency and day. */
export function openDayFile(bytes: Uint8Array, slug: string, day: string): { snapshots: number; hour(startSec: number): Promise<Uint8Array[]> } {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (file.length < HEAD || file.toString('latin1', 0, 4) !== MAGIC) throw new Error('not a Live day file');
  const from = HEAD + file.readUInt32BE(4);
  if (from > file.length) throw new Error('truncated Live day file');
  if (!headerSum(file.subarray(HEAD, from)).equals(file.subarray(8, HEAD))) throw new Error('damaged Live day file');
  const header = JSON.parse(file.toString('utf8', HEAD, from)) as Header;
  if (header.slug !== slug || header.day !== day) throw new Error('another day\'s Live file');
  const at = new Map<number, { snapshots: number; start: number; end: number }>();
  let next = from;
  for (const [start, snapshots, size] of header.hours) at.set(start, { snapshots, start: next, end: next += size });
  if (next !== file.length) throw new Error('truncated Live day file');
  return {
    snapshots: header.hours.reduce((n, h) => n + h[1], 0),
    async hour(startSec) {
      const part = at.get(startSec);
      if (!part) return []; // nothing was recorded that hour
      const bodies = unpackFrames(await decompress(file.subarray(part.start, part.end)));
      if (bodies.length !== part.snapshots) throw new Error('an hour of a Live day file is not whole');
      return bodies;
    },
  };
}
