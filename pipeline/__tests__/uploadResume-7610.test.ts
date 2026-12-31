import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReleaseManifest } from '../releaseGuard';

// CIV-7610: an upload that broke off is finished, not started over, and the manifest still goes up last.
const bucket = vi.hoisted(() => new Map<string, { size: number; etag: string }>());
const sent = vi.hoisted(() => [] as string[]);
const failAt = vi.hoisted(() => ({ key: '' }));

vi.mock('../loadEnv.js', () => ({ LOADED_ENV_FILE: 'test' }));
vi.mock('../r2', async importOriginal => {
  const put = (key: string, body: Buffer) => {
    if (failAt.key && key.endsWith(failAt.key)) throw new Error('R2 down');
    sent.push(key);
    bucket.set(key, { size: body.length, etag: createHash('md5').update(body).digest('hex') });
  };
  return {
    ...(await importOriginal<typeof import('../r2')>()),
    r2PutFile: vi.fn(async (key: string, file: string) => put(key, fs.readFileSync(file))),
    r2Put: vi.fn(async (key: string, body: string) => put(key, Buffer.from(body))),
    r2PutBytes: vi.fn(async (key: string, body: Buffer) => put(key, body)),
    r2List: vi.fn(async (prefix: string) => [...bucket.keys()].filter(k => k.startsWith(prefix))),
    r2ListObjects: vi.fn(async (prefix: string) => [...bucket].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, lastModified: null, ...o }))),
  };
});

const prefix = 'atlas/releases/release-new12345';
const manifest = {
  releaseId: 'release-new12345', generatedAt: '2026-12-26T12:00:00Z', routeArtifactSchemaVersion: 1, tileRulesVersion: 1,
  pmtilesKey: `${prefix}/atlas.pmtiles`, overviewPmtilesKey: `${prefix}/atlas-overview.pmtiles`, agencyPrefix: `${prefix}/agencies`,
} satisfies ReleaseManifest;
const agencyFiles = ['a.json', 'b.json', 'c.json'];
let dir: string, cwd: string;

beforeEach(() => {
  cwd = process.cwd();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-resume-'));
  fs.mkdirSync(path.join(dir, 'tmp/build/release-agencies'), { recursive: true });
  process.chdir(dir);
  for (const f of ['atlas.pmtiles', 'overview-routes.pmtiles']) fs.writeFileSync(path.join('tmp/build', f), f);
  for (const f of agencyFiles) fs.writeFileSync(path.join('tmp/build/release-agencies', f), `{"file":"${f}"}`);
  bucket.clear();
  sent.length = 0;
  failAt.key = '';
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  process.chdir(cwd);
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const upload = async () => {
  const { uploadRelease } = await import('../build-pmtiles');
  await uploadRelease({ manifest, agencyFiles, searchFiles: [] }, path.resolve('tmp/build'));
};

it('sends only what the first try did not, the manifest last', async () => {
  failAt.key = '/c.json';
  await expect(upload()).rejects.toThrow('R2 down');
  expect(bucket.has(`${prefix}/manifest.json`)).toBe(false);
  expect(fs.existsSync('tmp/atlas-release-manifest.json')).toBe(false);
  expect(sent).toContain(`${prefix}/agencies/a.json`);

  failAt.key = '';
  sent.length = 0;
  await upload();
  expect(sent).toEqual([`${prefix}/agencies/c.json`, `${prefix}/manifest.json`]);
  expect(JSON.parse(fs.readFileSync('tmp/atlas-release-manifest.json', 'utf8'))).toEqual(manifest);
});

it('sends a file again when R2 holds other content under its name, and trusts a large one sent in parts by its size', async () => {
  await upload();
  bucket.set(`${prefix}/agencies/b.json`, { size: fs.statSync('tmp/build/release-agencies/b.json').size, etag: '0'.repeat(32) });
  bucket.set(manifest.pmtilesKey, { size: fs.statSync('tmp/build/atlas.pmtiles').size, etag: `${'0'.repeat(32)}-7` });
  bucket.set(manifest.overviewPmtilesKey, { size: 1, etag: `${'0'.repeat(32)}-7` });
  sent.length = 0;
  await upload();
  expect(sent).toEqual([manifest.overviewPmtilesKey, `${prefix}/agencies/b.json`, `${prefix}/manifest.json`]);
});
