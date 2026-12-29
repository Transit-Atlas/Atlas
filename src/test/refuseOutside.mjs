/**
 * CIV-7888: refuses connections to storage and to our own published files. Plain JavaScript: the test process loads it, and so does every
 * Node program (NODE_OPTIONS, set in noRealStorage.ts) and worker thread a test starts. Each refusal is written to ATLAS_TEST_REFUSED as
 * well as thrown, so the test fails even where the code swallows the error, or connects after the test has ended.
 */
import fs, { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import threads from 'node:worker_threads';

const STORAGE_HOST = /(^|\.)(r2\.cloudflarestorage\.com|api\.cloudflare\.com|amazonaws\.com)\.?$/i;
/** Our own published files, sites and readers (noRealStorage-7888.test.ts checks each address the code reads is here), and Google's figures, whose key is in the home folder (local-api/analytics.ts). */
const PUBLIC_HOST = /(^|\.)(r2\.dev|transitatlas\.fyi|workers\.dev|googleapis\.com)\.?$/i;

/** @param {string} host */
export const howToFix = host => PUBLIC_HOST.test(host) ? 'Import src/test/savedReads.ts, or answer the read in the test' : 'Mock what it reads and writes in pipeline/r2.ts';

/** @param {string} what */
export function noteRefused(what) {
  if (process.env.ATLAS_TEST_REFUSED) appendFileSync(process.env.ATLAS_TEST_REFUSED, `${what}\n`);
}

/** The home folder's keys and sign-ins. To a test they aren't there, as on GitHub, so a reader that turns to them where the keys are blank finds none. */
const KEY_FOLDERS = ['Developer/Credentials', '.config/atlas', '.config/atlas-live-read', '.config/atlas-mdb', '.config/atlas-studio', '.config/.wrangler', '.wrangler', 'Library/Preferences/.wrangler'];
const FOLDERS = KEY_FOLDERS.map(f => join(homedir(), f) + sep);

/** @param {unknown} file */
export function isHomeKeyFile(file) {
  const path = file instanceof URL ? fileURLToPath(file) : typeof file === 'string' ? resolve(file) : null;
  return path != null && FOLDERS.some(f => path.startsWith(f));
}

/** @param {unknown} file */
const missing = file => Object.assign(new Error(`ENOENT: no such file or directory, open '${file}' (a key file: src/test/noRealStorage.ts)`), { code: 'ENOENT' });

const real = net.Socket.prototype.connect;
if (!('refusesOutside' in real)) {
  /** @this {net.Socket} @param {...any} args */
  const connect = function (...args) {
    // Node passes its own calls on as one list: [options, callback].
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const host = first && typeof first === 'object' ? first.host : typeof second === 'string' ? second : undefined;
    if (!host || !(STORAGE_HOST.test(host) || PUBLIC_HOST.test(host))) return Reflect.apply(real, this, args);
    noteRefused(host);
    process.nextTick(() => this.destroy(new Error(`A test tried to reach real storage (${host}). ${howToFix(host)}: src/test/noRealStorage.ts.`)));
    return this;
  };
  net.Socket.prototype.connect = Object.assign(connect, { refusesOutside: true });
  const { existsSync } = fs;
  fs.existsSync = file => !isHomeKeyFile(file) && existsSync(file);
  /** @type {any} */
  const files = fs, promises = fs.promises;
  for (const [on, names] of [[files, ['readFileSync', 'openSync', 'readFile', 'open', 'createReadStream']], [promises, ['readFile', 'open']]]) {
    for (const name of names) {
      const read = on[name];
      /** @param {...any} args */
      on[name] = on === promises ? async (...args) => { if (isHomeKeyFile(args[0])) throw missing(args[0]); return read.apply(on, args); }
        : (...args) => { if (isHomeKeyFile(args[0])) throw missing(args[0]); return read.apply(on, args); };
    }
  }
  // A worker thread doesn't read NODE_OPTIONS set after the process started, so it is told directly.
  const { Worker } = threads;
  threads.Worker = class extends Worker {
    /** @param {string | URL} file @param {import('node:worker_threads').WorkerOptions} [options] */
    constructor(file, options = {}) { super(file, { ...options, execArgv: [...(options.execArgv ?? process.execArgv), '--require', import.meta.filename] }); }
  };
  syncBuiltinESMExports();
}
