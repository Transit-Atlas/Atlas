import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn(async () => { throw new Error('R2 was called in no-write mode'); });
vi.mock('@aws-sdk/client-s3', async importOriginal => {
  const real = await importOriginal<typeof import('@aws-sdk/client-s3')>();
  return { ...real, S3Client: vi.fn(() => ({ send })) };
});

const { r2DeleteKeys, r2NoWrite, r2Put, r2PutArchive, r2PutArchiveJson, r2PutFile } = await import('../r2.js');

// CIV-4139: the weekly refresh's no-write mode skips every upload and delete and lists them, so refresh code can run in
// the cloud on read-only keys before merge.
describe('R2 no-write mode (CIV-4139)', () => {
  let dir: string;
  const saved = { ...process.env };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'r2-no-write-'));
    Object.assign(process.env, {
      ATLAS_NO_WRITE: '1', ATLAS_NO_WRITE_LOG: join(dir, 'skipped.tsv'),
      R2_BUCKET_NAME: 'public-bucket', R2_ARCHIVE_BUCKET_NAME: 'archive-bucket', R2_PUBLIC_URL: 'https://data.example',
    });
    send.mockClear();
  });
  afterEach(() => {
    process.env = { ...saved };
    rmSync(dir, { recursive: true, force: true });
  });

  it('skips and lists every put and delete without calling R2', async () => {
    const file = join(dir, 'tiles.pmtiles');
    writeFileSync(file, 'abcd');
    expect(r2NoWrite()).toBe(true);
    expect(await r2Put('atlas/agencies.json', '{}')).toBe('https://data.example/atlas/agencies.json');
    await r2PutFile('atlas/tiles.pmtiles', file, 'application/octet-stream');
    await r2PutArchive('gtfs/ttc/feed.zip', Buffer.from('zip'), 'application/zip');
    await r2PutArchiveJson('history/ttc/latest.json', '[]');
    expect(await r2DeleteKeys(['atlas/old-1.json', 'atlas/old-2.json'])).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(readFileSync(join(dir, 'skipped.tsv'), 'utf8').trim().split('\n')).toEqual([
      'put\tpublic-bucket\tatlas/agencies.json\t2',
      'put\tpublic-bucket\tatlas/tiles.pmtiles\t4',
      'put\tarchive-bucket\tgtfs/ttc/feed.zip\t3',
      'put\tarchive-bucket\thistory/ttc/latest.json\t2',
      'delete\tpublic-bucket\tatlas/old-1.json',
      'delete\tpublic-bucket\tatlas/old-2.json',
    ]);
  });

  it('keeps the History sidecars it would have written, and only those (CIV-5984)', async () => {
    process.env.ATLAS_NO_WRITE_SIDECARS = dir;
    await r2PutArchiveJson('history-v2/nfta/20270227.json', '{"slug":"nfta"}');
    await r2PutArchiveJson('history/nfta/latest.json', '{}');
    expect(send).not.toHaveBeenCalled();
    expect(readFileSync(join(dir, 'history-v2/nfta/20270227.json'), 'utf8')).toBe('{"slug":"nfta"}');
    expect(existsSync(join(dir, 'history/nfta/latest.json'))).toBe(false);
  });

  it('is off unless ATLAS_NO_WRITE is exactly 1', () => {
    process.env.ATLAS_NO_WRITE = '';
    expect(r2NoWrite()).toBe(false);
    process.env.ATLAS_NO_WRITE = 'true';
    expect(r2NoWrite()).toBe(false);
  });
});

// The workflow side: in no-write the refresh gets the read-only keys, and every step that writes (R2 with write keys,
// pull requests, issues, Linear) runs only in write mode.
describe('refresh-feeds.yml no-write mode (CIV-4139)', () => {
  const yml = readFileSync(new URL('../../.github/workflows/refresh-feeds.yml', import.meta.url), 'utf8');
  const steps = yml.split(/\n(?=      - (?:name|uses): )/).slice(1);
  const ifOf = (step: string) => step.match(/\n        if: (.*)/)?.[1] ?? '';

  it('the Monday run is write and a dispatch defaults to no-write', () => {
    expect(yml).toContain("MODE: ${{ github.event_name == 'schedule' && 'write' || inputs.mode }}");
    expect(yml).toMatch(/mode:\n(?:        .*\n)*?        default: no-write/);
  });

  it('the refresh step reads with read-only keys in no-write', () => {
    const refresh = steps.find(s => s.startsWith('      - name: Refresh agency feeds'))!;
    expect(refresh).toContain("&& secrets.R2_ACCESS_KEY_ID || secrets.R2_RO_ACCESS_KEY_ID");
    expect(refresh).toContain("ATLAS_NO_WRITE: ${{ env.MODE == 'no-write' && '1' || '' }}");
  });

  it('every other step that can write runs only in write mode', () => {
    const writers = steps.filter(s => !s.startsWith('      - name: Refresh agency feeds')
      && /secrets\.R2_ACCESS_KEY_ID|GITHUB_TOKEN|LINEAR_API_KEY|create-pull-request|ANTHROPIC_API_KEY/.test(s));
    expect(writers.length).toBeGreaterThan(10);
    for (const step of writers) {
      const guard = ifOf(step);
      const name = step.match(/name: (.*)/)?.[1];
      expect(guard.includes("env.MODE == 'write'") || guard.includes('steps.refresh-pr.outputs'), name).toBe(true);
    }
  });
});
