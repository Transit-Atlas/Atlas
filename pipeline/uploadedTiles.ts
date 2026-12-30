/**
 * CIV-7818: whether the uploaded map file is the one built on this machine. The coverage check used to read the uploaded
 * file again tile by tile, about 8,500 paid reads a release, after passing on the built one. One read of the whole file
 * compares every byte, and then the check can read the built copy for nothing.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_DIR, BUILT_RELEASE_FILE } from './builtRelease.js';

const TRIES = 3;
const TIMEOUT_MS = 10 * 60_000;

/** The built map file of this release, when this machine still has it. */
export function builtTilesOf(releaseId: string | undefined, buildDir = BUILD_DIR): string | null {
  const file = join(buildDir, 'atlas.pmtiles'), built = join(buildDir, BUILT_RELEASE_FILE);
  if (!releaseId || !existsSync(file) || !existsSync(built)) return null;
  const { manifest } = JSON.parse(readFileSync(built, 'utf8')) as { manifest?: { releaseId?: string } };
  return manifest?.releaseId === releaseId ? file : null;
}

async function fingerprint(chunks: AsyncIterable<Uint8Array>): Promise<string> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const c of chunks) { hash.update(c); bytes += c.length; }
  return `${bytes} bytes, ${hash.digest('hex')}`;
}

/** True when the uploaded file holds the same bytes as the built one, false when it can't be read; throws when they differ. */
export async function uploadedIsAsBuilt(url: string, filePath: string, { fetchImpl = fetch, waitMs = 5_000 }: { fetchImpl?: typeof fetch; waitMs?: number } = {}): Promise<boolean> {
  const built = await fingerprint(createReadStream(filePath));
  for (let i = 1; i <= TRIES; i++) {
    let uploaded: string;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok || !res.body) throw new Error(`the answer was ${res.status}`);
      uploaded = await fingerprint(res.body as unknown as AsyncIterable<Uint8Array>);
    } catch (e) {
      console.warn(`The uploaded map file couldn't be read whole (try ${i} of ${TRIES}): ${(e as Error).message}`);
      if (i < TRIES) await new Promise(r => setTimeout(r, waitMs));
      continue;
    }
    if (uploaded !== built) throw new Error(`The uploaded map file isn't the one that was built and checked: ${uploaded}, against ${built}.`);
    return true;
  }
  return false;
}
