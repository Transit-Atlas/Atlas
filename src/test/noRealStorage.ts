/**
 * CIV-7888: no test can reach real storage, our public files or the live reader, whatever keys this Mac or a cloud job has loaded. Every
 * test file runs this first.
 * 1. The storage keys are blank, not missing: a settings file loaded partway through a test (dotenv, process.loadEnvFile) never replaces
 *    a name that is already set, and a program the test starts gets the blanks too.
 * 2. A test that puts keys back, or takes the blanks away, still can't connect: the connection to storage is refused here, and the test
 *    fails even where the code under test swallows the error.
 * 3. Our public files and the live reader are refused the same way: every full run paid for those reads, and a test that depends on live
 *    data fails when the data changes. src/test/savedReads.ts answers them.
 * A test that needs storage mocks what it reads and writes (pipeline/r2.ts), or uses a server on this machine.
 */
import net from 'node:net';
import { afterAll, afterEach } from 'vitest';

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

const STORAGE_HOST = /(^|\.)(r2\.cloudflarestorage\.com|api\.cloudflare\.com|amazonaws\.com)\.?$/i;
/** Our own published files, sites and readers (noRealStorage-7888.test.ts checks each address the code reads is here), and Google's figures, whose key is in the home folder (local-api/analytics.ts). */
const PUBLIC_HOST = /(^|\.)(r2\.dev|transitatlas\.fyi|workers\.dev|googleapis\.com)\.?$/i;
const howToFix = (host: string) => PUBLIC_HOST.test(host) ? 'Import src/test/savedReads.ts, or answer the read in the test' : 'Mock what it reads and writes in pipeline/r2.ts';
interface Guard { refused: string[] }
type GuardedConnect = typeof net.Socket.prototype.connect & { guard?: Guard };

/** One per worker: a second test file in it finds the first one's. */
function guardConnections(): Guard {
  const real = net.Socket.prototype.connect as GuardedConnect;
  if (real.guard) return real.guard;
  const guard: Guard = { refused: [] };
  const connect = function (this: net.Socket, ...args: unknown[]) {
    // Node passes its own calls on as one list: [options, callback].
    const [first, second] = Array.isArray(args[0]) ? args[0] as unknown[] : args;
    const host = first && typeof first === 'object' ? (first as { host?: string }).host : typeof second === 'string' ? second : undefined;
    if (!host || !(STORAGE_HOST.test(host) || PUBLIC_HOST.test(host))) return (real as (...a: unknown[]) => net.Socket).apply(this, args);
    guard.refused.push(host);
    process.nextTick(() => this.destroy(new Error(`A test tried to reach real storage (${host}). ${howToFix(host)}: src/test/noRealStorage.ts.`)));
    return this;
  } as GuardedConnect;
  connect.guard = guard;
  net.Socket.prototype.connect = connect;
  return guard;
}
const guard = guardConnections();

/** The connections refused since the last call, for the guard's own test. */
export const takeRefused = (): string[] => guard.refused.splice(0);

function failIfRefused() {
  const hosts = [...new Set(takeRefused())];
  if (hosts.length) throw new Error(`This test tried to reach real storage (${hosts.join(', ')}). ${[...new Set(hosts.map(howToFix))].join('. ')}: src/test/noRealStorage.ts.`);
}
afterEach(failIfRefused);
afterAll(failIfRefused);
