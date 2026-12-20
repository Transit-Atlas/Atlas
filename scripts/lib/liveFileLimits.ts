import { gzipSync } from 'node:zlib';
import { LIVE_FILE_LIMITS } from '../../shared/rules/live';

/** CIV-6170: what is wrong with one of the small whole-agency files' size, in words, or null when it is within its limit. */
export function liveFileOverLimit(kind: keyof typeof LIVE_FILE_LIMITS, text: string): string | null {
  const limit = LIVE_FILE_LIMITS[kind];
  const bytes = Buffer.byteLength(text);
  if (bytes > limit.bytes) return `is ${bytes} bytes, over ${limit.bytes}`;
  const compressed = gzipSync(text).length;
  return compressed > limit.compressed ? `is ${compressed} bytes compressed, over ${limit.compressed}` : null;
}
