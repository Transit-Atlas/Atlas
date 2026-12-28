/** CIV-7775: one agency's timetable copied into the release being built, as it is (shared/releaseTimetable.ts reads it). */
import { writeFileSync } from 'node:fs';

/**
 * A URL's bytes, or null when it isn't there (404). A file that can't be read stops the build: left out, the release would say
 * the agency has no timetable.
 */
export async function fetchBytes(url: string, delayMs: (attempt: number, res?: Response) => number, retries = 5): Promise<Uint8Array | null> {
  let last = '';
  for (let i = 0; i < retries; i++) {
    let res: Response | undefined;
    try {
      res = await fetch(url);
      if (res.status === 404) return null;
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      last = `HTTP ${res.status}`;
    } catch (e) {
      res = undefined;
      last = e instanceof Error ? e.message : String(e);
    }
    if (i < retries - 1) await new Promise(r => setTimeout(r, delayMs(i, res)));
  }
  throw new Error(`Could not read ${url}: ${last}`);
}

/** Writes the first source that has one to `to`; false when none does. */
export async function copyTimetable(to: string, sources: Array<() => Promise<Uint8Array | null>>): Promise<boolean> {
  for (const read of sources) {
    const body = await read();
    if (!body) continue;
    writeFileSync(to, body);
    return true;
  }
  return false;
}
