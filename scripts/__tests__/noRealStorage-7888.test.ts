/** CIV-7888: the shared guard that keeps every test away from real storage. Nothing here leaves this machine: each connection is refused first. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { config } from 'dotenv';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BETA_SITE_URL, DEFAULT_BETA_R2_PUBLIC_URL, DEFAULT_R2_PUBLIC_URL, LIVE_READ_ORIGIN } from '../../shared/rules/paths';
import refusedAtEnd from '../../src/test/refusedAtEnd';
import { KEY_FILES, STORAGE_KEYS, takeRefused } from '../../src/test/noRealStorage';

const HOST = 'made-up.r2.cloudflarestorage.com';
const made = { R2_ACCOUNT_ID: 'made-up', R2_ACCESS_KEY_ID: 'made-up', R2_SECRET_ACCESS_KEY: 'made-up', R2_BUCKET_NAME: 'made-up' };
const dirs: string[] = [];
const settings = (keys: readonly string[]) => { const dir = mkdtempSync(join(tmpdir(), 'no-storage-')); dirs.push(dir); const file = join(dir, 'env'); writeFileSync(file, keys.map(k => `${k}=from-the-file\n`).join('')); return file; };
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true }); });

describe('no test reaches real storage (CIV-7888)', () => {
  it('keeps every key blank when a settings file is loaded partway through, in the test and in a program it starts', () => {
    const file = settings(STORAGE_KEYS);
    config({ path: file, quiet: true });
    process.loadEnvFile(file);
    expect(STORAGE_KEYS.filter(k => process.env[k] !== '')).toEqual([]);
    const child = execFileSync(process.execPath, ['-e', `process.loadEnvFile(${JSON.stringify(file)}); console.log(${JSON.stringify(STORAGE_KEYS)}.filter(k => process.env[k]).length)`], { encoding: 'utf8' });
    expect(child.trim()).toBe('0');
  });

  it('stops a write the test forgot to mock, before it connects', async () => {
    const { r2PutBytes } = await import('../../pipeline/r2');
    // The code around a write can swallow this error (.catch(() => null)); what is remembered fails the test all the same.
    await r2PutBytes('atlas/example.json', Buffer.from('{}'), 'application/json').then(() => { throw new Error('wrote'); }, e => expect(String(e)).toMatch(/Missing env var/));
    expect(takeRefused()).toEqual(['R2_BUCKET_NAME asked for']);
  });

  const connect = `require('node:net').connect(443, '${HOST}').on('error', e => console.log(e.message))`;
  it('refuses in a program the test starts and in a worker thread, and the test hears of both', async () => {
    expect(execFileSync(process.execPath, ['-e', connect], { encoding: 'utf8' })).toMatch(/tried to reach real storage/);
    expect(takeRefused()).toEqual([HOST]);
    const thread = new Worker(connect, { eval: true, stdout: true });
    await new Promise(done => thread.on('exit', done));
    expect(takeRefused()).toEqual([HOST]);
  });

  /** A made-up home folder with one key file in it. */
  const homeWith = (folder: string, name: string, text: string) => { const home = mkdtempSync(join(tmpdir(), 'home-')); dirs.push(home); mkdirSync(join(home, folder), { recursive: true }); const file = join(home, folder, name); writeFileSync(file, text); return { home, file }; };

  it.each(['Developer/Credentials', '.config/atlas', '.config/atlas-live-read', '.config/atlas-studio', '.config/.wrangler/config', '.wrangler/config', 'Library/Preferences/.wrangler/config'])('no reader finds a key file in the home folder\'s %s, however it looks', folder => {
    const { home, file } = homeWith(folder, 'keys.env', 'SECRET=made-up');
    writeFileSync(join(home, 'other.txt'), 'other');
    const look = `import fs, { existsSync, readFileSync, openSync, createReadStream } from 'node:fs'; import { readFile } from 'node:fs/promises'; import { pathToFileURL } from 'node:url';
      const f = ${JSON.stringify(file)}, found = [existsSync(f)];
      for (const read of [() => readFileSync(f), () => readFileSync(pathToFileURL(f)), () => fs.readFileSync(f), () => openSync(f), () => createReadStream(f), () => readFile(f), () => fs.promises.readFile(f), () => fs.promises.open(f)]) { try { await read(); found.push(true); } catch (e) { found.push(e.code); } }
      console.log(JSON.stringify([found, readFileSync(${JSON.stringify(join(home, 'other.txt'))}, 'utf8')]));`;
    const seen = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', look], { encoding: 'utf8', env: { ...process.env, HOME: home } }));
    expect(seen).toEqual([[false, ...Array.from({ length: 8 }, () => 'ENOENT')], 'other']);
  });

  it('the bucket inventory takes a key set to nothing as no key, and doesn\'t turn to the home folder', () => {
    const { home } = homeWith('.config/atlas', 'cf-r2-read.env', 'CLOUDFLARE_ACCOUNT_ID=made-up\nR2_ADMIN_READ_ACCESS_KEY_ID=made-up\nR2_ADMIN_READ_SECRET_ACCESS_KEY=made-up\n');
    // Without the guard above, which would hide the file; a connection ends the program instead.
    const noNetwork = `data:text/javascript,${encodeURIComponent("import net from 'node:net'; const c = net.Socket.prototype.connect; net.Socket.prototype.connect = function (...a) { if ([a].flat(2)[0]?.host) process.exit(9); return c.apply(this, a); };")}`;
    const run = (key: object) => spawnSync(process.execPath, ['--import', 'tsx', 'scripts/ops/r2-inventory.ts'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, NODE_OPTIONS: `--import ${noNetwork}`, ...key } as never });
    expect(run({ R2_INVENTORY_ACCESS_KEY_ID: '' })).toMatchObject({ status: 2, stderr: expect.stringContaining('No read-only R2 key') });
    expect(run({}).status).toBe(9); // with no setting at all it still reads the Mac's file
  });

  it('fails the run for a connection made after its test file has ended', () => {
    vi.stubEnv('ATLAS_TEST_REFUSED_DIR', ''); // put back afterwards: the run's own folder stays as it was
    const end = refusedAtEnd(), dir = process.env.ATLAS_TEST_REFUSED_DIR!;
    execFileSync(process.execPath, ['-e', connect], { env: { ...process.env, ATLAS_TEST_REFUSED: join(dir, 'late') } });
    expect(end).toThrow(HOST);
    const quiet = refusedAtEnd();
    expect(quiet).not.toThrow();
  });

  it('refuses the connection where a test puts keys back, and remembers it so the test fails', async () => {
    const client = new S3Client({ region: 'auto', endpoint: `https://${HOST}`, credentials: { accessKeyId: 'made-up', secretAccessKey: 'made-up' }, maxAttempts: 1 });
    await expect(client.send(new PutObjectCommand({ Bucket: 'made-up', Key: 'atlas/example.json', Body: '{}' }))).rejects.toThrow(/tried to reach real storage/);
    // The client puts the bucket's name in front of the host.
    const refused = takeRefused();
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.filter(h => h !== HOST && !h.endsWith(`.${HOST}`))).toEqual([]);
    for (const [k, v] of Object.entries(made)) vi.stubEnv(k, v);
    const { getR2Client } = await import('../../pipeline/r2');
    await expect(getR2Client().send(new PutObjectCommand({ Bucket: 'made-up', Key: 'atlas/example.json', Body: '{}' }), { abortSignal: AbortSignal.timeout(4_000) })).rejects.toThrow();
    expect(takeRefused().length).toBeGreaterThan(0);
  });

  it('refuses fetch, https and a plain socket alike, and leaves a server on this machine alone', async () => {
    await expect(fetch(`https://${HOST}/x`)).rejects.toThrow();
    await expect(new Promise((_, no) => https.get(`https://${HOST}/x`).on('error', no))).rejects.toThrow(/real storage/);
    await expect(new Promise((_, no) => net.connect(443, HOST).on('error', no))).rejects.toThrow(/real storage/);
    await expect(fetch('https://api.cloudflare.com/client/v4/made-up')).rejects.toThrow();
    expect(takeRefused()).toEqual([HOST, HOST, HOST, 'api.cloudflare.com']);
    const server = net.createServer(s => s.end('ok')); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const said = await new Promise<string>((yes, no) => net.connect((server.address() as net.AddressInfo).port, '127.0.0.1').on('data', d => yes(String(d))).on('error', no));
    server.close();
    expect(said).toBe('ok'); expect(takeRefused()).toEqual([]);
  });

  it('takes no keys from a file in the home folder where the blanks are read as missing', async () => {
    const { nowSource, readTokenEnv } = await import('../../mcp/liveNowData');
    const { mainCheckoutEnv } = await import('../../local-api/mcp-coverage'), { LIVE_READ_KEYS_FILE_ENV } = await import('../../local-api/liveReadKeysFile');
    expect(KEY_FILES).toContain(LIVE_READ_KEYS_FILE_ENV);
    expect(STORAGE_KEYS.filter(k => readTokenEnv(process.env)[k])).toEqual([]);
    expect(nowSource()).toBeNull();
    expect(mainCheckoutEnv()).toEqual({});
    // Google's key and property number: each has a file in the home folder too (local-api/analytics.ts).
    expect([process.env.GA4_KEY_FILE, process.env.GA4_PROPERTY_ID]).toEqual(['/dev/null', '']);
  });

  it('refuses our public files, the live reader and Google\'s figures too, and says what to import', async () => {
    const ours = [DEFAULT_R2_PUBLIC_URL, DEFAULT_BETA_R2_PUBLIC_URL, LIVE_READ_ORIGIN, 'https://analyticsdata.googleapis.com', 'https://oauth2.googleapis.com'];
    for (const origin of ours) await expect(fetch(`${origin}/made-up`).catch(e => { throw e.cause ?? e; })).rejects.toThrow(/savedReads/);
    expect(takeRefused()).toEqual(ours.map(o => new URL(o).host));
  });

  it('refuses each of these addresses, also where the name ends in a dot', async () => {
    const hosts = [HOST, 'made-up.s3.amazonaws.com', 'api.cloudflare.com', 'made-up.r2.dev', 'made-up.workers.dev', 'made-up.transitatlas.fyi', 'made-up.googleapis.com'].flatMap(h => [h, `${h}.`]);
    for (const host of hosts) await expect(new Promise((_, no) => net.connect(443, host).on('error', no)), host).rejects.toThrow(/real storage/);
    expect(takeRefused()).toEqual(hosts);
  });

  // The guard's whole point: with its afterEach gone, this passes and so fails the run.
  it.fails('fails a test whose own code swallows the refusal', async () => { await fetch(`https://${HOST}/x`).catch(() => null); });
  it('checks once more when the file ends, for a connection made outside a test', () => {
    expect(readFileSync('src/test/noRealStorage.ts', 'utf8')).toMatch(/^afterAll\(failIfRefused\);$/m);
  });

  it('answers a saved read without connecting', async () => {
    const real = globalThis.fetch;
    try {
      await import('../../src/test/savedReads');
      expect((await fetch(`${DEFAULT_R2_PUBLIC_URL}/atlas/live/made-up/manifest.json`)).status).toBe(404);
      const { onDemandOnlyAgencies } = await import('../../mcp/onDemandTools');
      expect(await onDemandOnlyAgencies('flex')).toEqual([]);
      expect(takeRefused()).toEqual([]);
      await expect(fetch(`https://${HOST}/x`)).rejects.toThrow(); expect(takeRefused()).toEqual([HOST]);
    } finally { globalThis.fetch = real; }
  });

  it('blanks every storage key the code names', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name === '__tests__' ? [] : e.isDirectory() ? files(join(dir, e.name)) : /\.(ts|mjs|mts)$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []);
    const named = new Set(['pipeline', 'scripts', 'mcp', 'shared', 'local-api', 'workers', 'api'].flatMap(files).flatMap(f => readFileSync(f, 'utf8').match(/\b(?:[A-Z]+_)*R2_(?:[A-Z]+_)*(?:KEY_ID|ACCOUNT_ID|SECRET(?:_ACCESS_KEY)?)\b|\bCLOUDFLARE_(?:[A-Z0-9]+_)*TOKEN\b/g) ?? []));
    expect([...named].filter(k => !(STORAGE_KEYS as readonly string[]).includes(k))).toEqual([]);
    expect(named.size).toBeGreaterThan(8);
  });

  it('runs first in every group of tests', () => {
    const lists = readFileSync('vitest.config.ts', 'utf8').match(/setupFiles: \[[^\]]*\]/g) ?? [];
    expect(lists.length).toBe(4);
    expect(lists.filter(l => !/^setupFiles: \[(resolve\(import\.meta\.dirname, )?'(\.\/)?src\/test\/noRealStorage\.ts'/.test(l))).toEqual([]);
  });
});
