/**
 * CIV-7888: no test can reach real storage, our public files or the live reader, whatever keys this Mac or a cloud job has loaded. Every
 * test file runs this first.
 * 1. The storage keys are blank, not missing: a settings file loaded partway through a test (dotenv, process.loadEnvFile) never replaces
 *    a name that is already set, and a program the test starts gets the blanks too.
 * 2. A test that puts keys back, or takes the blanks away, still can't connect: the connection to storage is refused here, and the test
 *    fails even where the code under test swallows the error.
 * 3. Our public files and the live reader are refused the same way: every full run paid for those reads, and a test that depends on live
 *    data fails when the data changes. src/test/savedReads.ts answers them.
 * 4. The same goes for worker threads and Node programs a test starts, for a write that stops at the blank keys, and for a connection made
 *    after the test has ended (refuseOutside.mjs, refusedAtEnd.ts).
 * A test that needs storage mocks what it reads and writes (pipeline/r2.ts), or uses a server on this machine.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach } from 'vitest';
import { howToFix, noteRefused } from './refuseOutside.mjs';

/** Every storage key the code or its settings files name (noRealStorage-7888.test.ts finds any that is missing). */
export const STORAGE_KEYS = [
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_RO_ACCESS_KEY_ID', 'R2_RO_SECRET_ACCESS_KEY',
  'R2_LIVE_READ_ACCESS_KEY_ID', 'R2_LIVE_READ_SECRET_ACCESS_KEY', 'R2_INVENTORY_ACCESS_KEY_ID', 'R2_INVENTORY_SECRET_ACCESS_KEY',
  'R2_ADMIN_READ_ACCESS_KEY_ID', 'R2_ADMIN_READ_SECRET_ACCESS_KEY',
  'ATLAS_MCP_R2_READ_ACCOUNT_ID', 'ATLAS_MCP_R2_READ_KEY_ID', 'ATLAS_MCP_R2_READ_SECRET',
  // Cloudflare's own API can change storage too (scripts/ops/live-lifecycle.ts).
  'CLOUDFLARE_API_TOKEN',
] as const;
for (const key of STORAGE_KEYS) process.env[key] = '';
/** Readers that turn to a key file in the home folder where the keys are blank (mcp/liveNowData.ts, local-api/liveReadKeysFile.ts, local-api/analytics.ts). They read an empty one here. */
export const KEY_FILES = ['ATLAS_MCP_R2_READ_ENV', 'ATLAS_LIVE_READ_KEYS_FILE', 'GA4_KEY_FILE'] as const;
for (const name of KEY_FILES) process.env[name] = '/dev/null';
process.env.GA4_PROPERTY_ID = '';

// This test file's refusals; what is left here after it has ended fails the run (refusedAtEnd.ts).
const log = process.env.ATLAS_TEST_REFUSED = join(process.env.ATLAS_TEST_REFUSED_DIR ?? tmpdir(), `${process.pid}-${randomUUID()}`);
// A program or worker thread the test starts refuses the same addresses.
const preload = `--import ${pathToFileURL(join(import.meta.dirname, 'refuseOutside.mjs')).href}`;
if (!process.env.NODE_OPTIONS?.includes(preload)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} ${preload}`.trim();

/**
 * pipeline/r2.ts calls this when it is asked for storage and finds no key: with the keys blank, that is a read or write the test forgot to
 * mock, and the code around it may swallow the error.
 */
(globalThis as { atlasStorageAsked?: (key: string) => void }).atlasStorageAsked = key => noteRefused(`${key} asked for`);

/** What was refused since the last call, for the guard's own test and for one about a missing key. */
export function takeRefused(): string[] {
  if (!existsSync(log)) return [];
  const refused = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  rmSync(log);
  return refused;
}

function failIfRefused() {
  const hosts = [...new Set(takeRefused())];
  if (hosts.length) throw new Error(`This test tried to reach real storage (${hosts.join(', ')}). ${[...new Set(hosts.map(howToFix))].join('. ')}: src/test/noRealStorage.ts.`);
}
afterEach(failIfRefused);
afterAll(failIfRefused);
