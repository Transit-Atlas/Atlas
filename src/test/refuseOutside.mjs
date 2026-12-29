/**
 * CIV-7888: refuses connections to storage and to our own published files. Plain JavaScript: the test process loads it, and so does every
 * Node program (NODE_OPTIONS, set in noRealStorage.ts) and worker thread a test starts. Each refusal is written to ATLAS_TEST_REFUSED as
 * well as thrown, so the test fails even where the code swallows the error, or connects after the test has ended.
 */
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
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
  // A worker thread doesn't read NODE_OPTIONS set after the process started, so it is told directly.
  const { Worker } = threads;
  threads.Worker = class extends Worker {
    /** @param {string | URL} file @param {import('node:worker_threads').WorkerOptions} [options] */
    constructor(file, options = {}) { super(file, { ...options, execArgv: [...(options.execArgv ?? process.execArgv), '--require', import.meta.filename] }); }
  };
  syncBuiltinESMExports();
}
