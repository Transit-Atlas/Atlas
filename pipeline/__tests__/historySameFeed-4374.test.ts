import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { escapeRegExp } from '../../shared/escapeRegExp.js';
import type { PutResult } from '../historyV2.js';
import { runUpload, type Remote } from '../history-v2-upload.js';
import { checkRereadReplacement, readFeedPath, replacementBackupKey, sameFeedAsRead, sameFeedReason, type ReadFeed } from '../historyV2Replace.js';

// CIV-4374 (Ryan's pick 1, "one rule across History"): an already re-read period whose rebuild read the very feed the
// stored file was built from differs only because of a later rule change, so it takes the rebuild (REPLACE, backed up).
// A different feed, or one that can't be proven the same (no hash stored, no record of what was read), stays KEPT PUBLISHED.
const ENV_ON = { ATLAS_HISTORY_V2: '1' };
const SLUG = 'nyct-bus-brooklyn';
const KEY = `history-v2/${SLUG}/20270102.json`;
const h = (c: string) => c.repeat(64);
const READ: ReadFeed = { feedSha256: h('a'), mainZipSha256: h('b') };

const quality = { holiday: false, reason: 'r', tripsOnRef: 100, medianTrips: 100, pickedBy: 'vote', weekStart: '20261228' };
const sidecar = (sunMidday: number, hashes: Record<string, string>) => JSON.stringify({
  version: 2, slug: SLUG, periodKey: '20270102', refDate: '20261230', refDateQuality: quality, ...hashes,
  routes: { B35: { rep: { h: 8 }, sun: { h: sunMidday } } }, reading: 'mainStretch',
});

class FakeRemote implements Remote {
  store = new Map<string, string>();
  overwritten: string[] = [];
  peek = async (key: string) => this.store.get(key) ?? null;
  sink = {
    put: async (key: string, body: string): Promise<PutResult> => {
      const ex = this.store.get(key);
      if (ex != null) return ex === body ? 'unchanged' : 'conflict';
      this.store.set(key, body);
      return 'written';
    },
  };
  overwrite = async (key: string, body: string) => { this.overwritten.push(key); this.store.set(key, body); };
}

/** Published B35 Sunday midday 8, rebuilt 12 (the run 49240798898 case); the pinned rebuild keeps the published hashes. */
async function upload(hashes: Record<string, string>, read: ReadFeed | null, write: boolean, rebuilt = sidecar(12, hashes)) {
  const published = sidecar(8, hashes);
  const dir = mkdtempSync(join(tmpdir(), 'hist-samefeed-'));
  mkdirSync(join(dir, 'history-v2', SLUG), { recursive: true });
  writeFileSync(join(dir, KEY), rebuilt);
  if (read) {
    mkdirSync(dirname(join(dir, readFeedPath(SLUG, '20270102'))), { recursive: true });
    writeFileSync(join(dir, readFeedPath(SLUG, '20270102')), JSON.stringify(read));
  }
  const r = new FakeRemote();
  r.store.set(KEY, published);
  const lines: string[] = [];
  const code = await runUpload({ log: l => lines.push(l), argv: ['--slug', SLUG, '--dir', dir, '--replace-approved', 'CIV-4374', ...(write ? ['--write'] : [])], env: ENV_ON, makeRemote: async () => r });
  return { code, out: lines.join('\n'), r, published, rebuilt };
}

describe('an already re-read period read from the same feed takes the rebuild (CIV-4374, one rule across History)', () => {
  const replaces: Array<[string, Record<string, string>]> = [
    ['mainZipSha256 and feedSha256 both match', { feedSha256: READ.feedSha256, mainZipSha256: READ.mainZipSha256 }],
    ['an older file with feedSha256 only, matching the feed set read', { feedSha256: READ.feedSha256 }],
  ];
  for (const [name, hashes] of replaces) {
    it(`${name}: REPLACE "same feed, later rules", backed up`, async () => {
      const dry = await upload(hashes, READ, false);
      expect(dry.code).toBe(0);
      expect(dry.out).toMatch(new RegExp(`${KEY}  \\d+ bytes  REPLACE \\(CIV-4374: ${escapeRegExp(sameFeedReason(1))}; backup `));
      expect(dry.out).not.toContain('KEPT PUBLISHED');
      const { code, out, r, published, rebuilt } = await upload(hashes, READ, true);
      expect(code).toBe(0);
      expect(out).toContain('same feed, later rules; 1 field(s) differ');
      const backup = replacementBackupKey('CIV-4374', KEY, published);
      expect(r.overwritten).toEqual([KEY]);
      expect(r.store.get(KEY)).toBe(rebuilt);
      expect(r.store.get(backup)).toBe(published);
    });
  }

  const kept: Array<[string, Record<string, string>, ReadFeed | null]> = [
    ['a different main zip', { feedSha256: READ.feedSha256, mainZipSha256: h('c') }, READ],
    ['a different feed set (another supplemental zip)', { feedSha256: h('d'), mainZipSha256: READ.mainZipSha256 }, READ],
    ['a different feed set, feedSha256 only', { feedSha256: h('d') }, READ],
    ['no hash on the stored file', {}, READ],
    ['no record of what the rebuild read', { feedSha256: READ.feedSha256, mainZipSha256: READ.mainZipSha256 }, null],
  ];
  for (const [name, hashes, read] of kept) {
    it(`${name}: KEPT PUBLISHED, never written (dry run and write)`, async () => {
      for (const write of [false, true]) {
        const { code, out, r, published } = await upload(hashes, read, write);
        expect(code).toBe(0);
        expect(out.split('\n')).toContainEqual(`KEPT PUBLISHED: ${KEY} (1 field(s) differ from the rebuild)`);
        expect(out).not.toContain('same feed, later rules');
        expect(r.store.get(KEY)).toBe(published);
        expect(r.overwritten).toEqual([]);
      }
    });
  }

  it('same feed but a top-level field differs: not a rule change, kept', () => {
    const hashes = { feedSha256: READ.feedSha256 };
    const rebuilt = sidecar(12, hashes).replace('"refDate":"20261230"', '"refDate":"20261231"');
    expect(checkRereadReplacement(sidecar(8, hashes), rebuilt, READ)).toMatchObject({ ok: false, refusal: 'already-read' });
  });

  it('sameFeedAsRead needs a stored hash and a read record', () => {
    expect(sameFeedAsRead({ mainZipSha256: READ.mainZipSha256 }, READ)).toBe(true);
    expect(sameFeedAsRead({}, READ)).toBe(false);
    expect(sameFeedAsRead({ feedSha256: READ.feedSha256 }, undefined)).toBe(false);
  });

  it('the rebuild records what it read and the dry run carries it to the upload', () => {
    expect(readFileSync('pipeline/backfill-history-v2.ts', 'utf8')).toMatch(/readFeedPath\(slug, periodKey\)/);
    const wf = readFileSync('.github/workflows/history-rebuild.yml', 'utf8');
    expect(wf).toContain('cp "$D/rebuilt-$sh"/full-rebuild/history-v2-read/"$s"/*.json "$D/full-rebuild/history-v2-read/$s/"');
  });
});
