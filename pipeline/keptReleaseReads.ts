/**
 * CIV-7773: a dry run reads the live release's agency files from the copy on its own runner (scripts/ops/cloud-job-data.ts),
 * which earlier dry runs filled, instead of from storage on both sides. Only the dry-run job sets ATLAS_KEPT_RELEASE; publishing
 * runs never do. The release pointer is always read from storage, so a new release is seen at once.
 */
import { releaseAgenciesPrefix } from '../shared/rules/paths.js';

const AGENCY_FILE = new RegExp(`^${releaseAgenciesPrefix('[^/]+')}/[^/]+\\.json$`);
/** Longer than the copy's own longest wait for earlier runs' files. */
const WAIT_MS = 120_000;
/** After this many failures in a row the copy isn't asked again: one that hangs would cost each read the whole wait. */
const GIVE_UP = 3;
let failures = 0, said = false;

/** A release's agency file from the copy; null when it isn't one, there is no copy, or the copy can't answer: storage is asked then. */
export async function keptReleaseText(key: string, address = process.env.ATLAS_KEPT_RELEASE): Promise<string | null> {
  if (!address || failures >= GIVE_UP || !AGENCY_FILE.test(key)) return null;
  try {
    const answer = await fetch(`${address}/${key}`, { signal: AbortSignal.timeout(WAIT_MS) });
    if (answer.ok) { const text = await answer.text(); failures = 0; return text; }
    await answer.body?.cancel();
    // A file the copy says isn't there is asked for once more, so a wrong copy can't make an agency look new.
    if (answer.status !== 404) throw new Error(`HTTP ${answer.status}`);
  } catch (error) {
    failures++;
    if (!said) console.warn(`Kept release files: not used for everything (${error instanceof Error ? error.message : String(error)}); reading from storage.`);
    said = true;
  }
  return null;
}
