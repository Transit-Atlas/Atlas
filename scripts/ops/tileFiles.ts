/**
 * CIV-7761: a release's map tile files for a cloud job. A page reads one in hundreds of parts, each a billed read (58,000 on
 * December 26), so after TILES_AFTER parts the job downloads the whole file once and answers from that. For this job only: the
 * name holds the release, and a release's tiles are never rewritten (r2.ts sends them as immutable).
 */
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { StoredObject } from './cloudJobData.js';
import { KEEP_FREE, type KeptFile, why } from './releaseCopy.js';

/** Parts read from R2 before the whole file is worth fetching: a page or two reads fewer. */
export const TILES_AFTER = 20;
const TILES = /^atlas\/releases\/[^/]+\/[\w-]+\.pmtiles$/;
export const isTileFile = (key: string): boolean => TILES.test(key);

export function tileFiles({ dir, download, size, room }: {
  dir: string; download(key: string, to: string): Promise<StoredObject>;
  /** The file's size and ETag, without its body. */
  size(key: string): Promise<StoredObject>; room(): number;
}) {
  const parts = new Map<string, number>(), ready = new Map<string, KeptFile>(), problems: string[] = [];
  let answered = 0;
  async function fetchWhole(key: string, n: number): Promise<void> {
    const file = join(dir, `${n}.pmtiles`);
    try {
      const { ContentLength: whole, ETag } = await size(key);
      if (!whole || !ETag) throw Object.assign(new Error(), { name: 'NoSize' });
      if (room() < KEEP_FREE + whole) { problems.push('no room for a map tile file'); return; }
      mkdirSync(dir, { recursive: true });
      const got = await download(key, file);
      if (statSync(file).size !== whole || got.ETag !== ETag) throw Object.assign(new Error(), { name: 'WrongBytes' });
      ready.set(key, { ...got, file, size: whole });
    } catch (error) { problems.push(`a map tile file not kept (${why(error)})`); rmSync(file, { force: true }); }
  }
  return {
    /** The whole file, once this job has it; null while a part has to come from R2. Never waits, and fetches each file once. */
    file(key: string): KeptFile | null {
      const whole = ready.get(key);
      if (whole) { answered++; return whole; }
      const n = (parts.get(key) ?? 0) + 1;
      parts.set(key, n);
      if (n === TILES_AFTER) void fetchWhole(key, [...parts.keys()].indexOf(key));
      return null;
    },
    counts: () => ({ answered, problems }),
  };
}
