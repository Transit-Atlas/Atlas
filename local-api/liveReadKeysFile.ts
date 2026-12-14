/**
 * CIV-5732: where the private Live bucket's read-only keys live, like the MDB token in ~/.config/atlas-mdb/token:
 * ~/.config/atlas-live-read/keys.env, owner-only (folder 700, file 600) and holding only MCP_COVERAGE_ENV_KEYS (made once
 * by scripts/ops/setup-live-read-keys.ts). Kept apart from mcp-coverage.ts, which never touches the process environment.
 */
import { homedir } from 'node:os';
import { resolve } from 'node:path';

/** Env var that points the readers at another key file (tests use a temp file). */
export const LIVE_READ_KEYS_FILE_ENV = 'ATLAS_LIVE_READ_KEYS_FILE';

/** The key file's path, worked out on each call, not at module load (the atlas-live-read Worker bundles the readers). */
export function liveReadKeysFile(): string {
  return process.env[LIVE_READ_KEYS_FILE_ENV] || resolve(homedir(), '.config/atlas-live-read/keys.env');
}
