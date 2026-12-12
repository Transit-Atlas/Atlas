/**
 * CIV-5123/CIV-5082: where the private Atlas-Editorial checkout is, the same pattern as atlasInternal.ts. On the Mac it is
 * the one checkout in ~/Developer/Code/Platforms/Atlas-editorial; ATLAS_EDITORIAL_DIR points elsewhere. Dev server only.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';

export const ATLAS_EDITORIAL_HOME_PATH = 'Developer/Code/Platforms/Atlas-editorial';

/** ATLAS_EDITORIAL_DIR when set, else the checkout under the home folder. */
export function atlasEditorialDir(): string {
  return process.env.ATLAS_EDITORIAL_DIR || join(homedir(), ATLAS_EDITORIAL_HOME_PATH);
}
