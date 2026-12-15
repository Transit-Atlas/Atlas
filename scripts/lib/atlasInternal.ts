/**
 * CIV-4572 (Ryan picked 1 on CIV-4574): the docs, DECISIONS, the MCP test log and the question bank live in the private
 * Transit-Atlas/Atlas-Internal repo, at the same paths they had here (docs/..., mcp/QUESTIONS.md, mcp/TEST-LOG.md).
 * On the Mac it is the one checkout in ~/Developer/Code/Platforms/Atlas-Internal; CI checks it out and sets
 * ATLAS_INTERNAL_DIR. This is the one place that says where it is.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The checkout's place under the home folder on this Mac. */
export const ATLAS_INTERNAL_HOME_PATH = 'Developer/Code/Platforms/Atlas-Internal';

/** ATLAS_INTERNAL_DIR when set (CI), else the checkout under the home folder. A given home (a test's) always wins. */
export function atlasInternalDir(home?: string): string {
  if (home !== undefined) return join(home, ATLAS_INTERNAL_HOME_PATH);
  return process.env.ATLAS_INTERNAL_DIR || join(homedir(), ATLAS_INTERNAL_HOME_PATH);
}

export const atlasInternalPath = (...parts: string[]): string => join(atlasInternalDir(), ...parts);

/** The question bank and the MCP test log. */
export const QUESTIONS_FILE = () => atlasInternalPath('mcp', 'QUESTIONS.md');
export const TEST_LOG_FILE = () => atlasInternalPath('mcp', 'TEST-LOG.md');

/**
 * For guard tests that read Atlas-Internal: true when the checkout is there. A Mac without it skips the test with a
 * notice; GitHub Actions never skips (it checks the repo out), so a missing checkout there fails instead of passing quietly.
 */
export function atlasInternalForTests(what: string): boolean {
  if (existsSync(join(atlasInternalDir(), 'docs'))) return true;
  if (process.env.GITHUB_ACTIONS) throw new Error(`${what} reads Atlas-Internal, which CI must check out (ATLAS_INTERNAL_DIR=${atlasInternalDir()} has no docs/); a test that reads it belongs in scripts/ci/internal-repo-tests.txt (CIV-5856).`);
  console.warn(`Skipped: ${what} reads Atlas-Internal, which isn't at ${atlasInternalDir()}.`);
  return false;
}
