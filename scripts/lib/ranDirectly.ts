import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Whether the file this is asked from (`import.meta.url`) is the script that was started, rather than one a test or another
 * script imports. Real paths are compared, because Node gives a module's real path but leaves the started path as it was
 * typed: through a linked folder the two differ, and the script would end green without doing anything (CIV-7314, CIV-7553).
 */
export function ranDirectly(metaUrl: string): boolean {
  const started = process.argv[1];
  if (!started) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(started);
  } catch {
    return false; // What was started isn't a file, as with `node -e`.
  }
}
