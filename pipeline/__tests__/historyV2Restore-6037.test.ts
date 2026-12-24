// CIV-6037: putting back the files a History re-read replaced. Fake bucket only; nothing here reaches R2.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Remote } from '../history-v2-upload.js';
import { replacementBackupKey } from '../historyV2Replace.js';
import { runSidecarRestore } from '../history-v2-restore.js';

const sidecar = (slug: string, periodKey: string, h: number, reading?: string) =>
  JSON.stringify({ version: 2, slug, periodKey, refDate: '20240910', routes: { A: { rep: { h } } }, ...(reading ? { reading } : {}) });
const FILES = [
  { slug: 'guelph', period: '20250830', old: sidecar('guelph', '20250830', 15), made: sidecar('guelph', '20250830', 30, 'mainStretch') },
  { slug: 'nyct-bus-bronx', period: '20270102', old: sidecar('nyct-bus-bronx', '20270102', 10, 'mainStretch'), made: sidecar('nyct-bus-bronx', '20270102', 20, 'mainStretch') },
].map(f => ({ ...f, key: `history-v2/${f.slug}/${f.period}.json`, backup: replacementBackupKey('CIV-4374', `history-v2/${f.slug}/${f.period}.json`, f.old) }));

let dir: string;
let store: Map<string, string>;
let writes: string[];
const makeRemote = async (): Promise<Remote> => ({
  peek: async k => store.get(k) ?? null,
  sink: { put: async (k, b) => { const had = store.get(k); if (had === b) return 'unchanged'; if (had != null) return 'conflict'; store.set(k, b); writes.push(k); return 'written'; } },
  overwrite: async (k, b) => { store.set(k, b); writes.push(k); },
});
async function run(write: boolean): Promise<{ code: number; text: string }> {
  const lines: string[] = [];
  const code = await runSidecarRestore({ argv: ['--run-dir', dir, '--ticket', 'CIV-6037', ...(write ? ['--write'] : [])], env: { ATLAS_HISTORY_V2: '1' }, log: l => lines.push(l), makeRemote });
  return { code, text: lines.join('\n') };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'history-restore-'));
  store = new Map();
  writes = [];
  for (const f of FILES) {
    const made = join(dir, 'history-rebuild-write-x-1', f.slug, 'rebuilt/full-rebuild', f.key);
    mkdirSync(dirname(made), { recursive: true });
    writeFileSync(made, f.made);
    writeFileSync(join(dir, 'history-rebuild-write-x-1', f.slug, 'upload.txt'), `2026-12-15 x\n  replaced ${f.key} (backup ${f.backup})\nReplaced 1\n`);
    store.set(f.key, f.made);
    store.set(f.backup, f.old);
  }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('history-v2-restore (CIV-6037)', () => {
  it('a dry run checks every backup, names the ones already marked as re-read, and writes nothing', async () => {
    const r = await run(false);
    expect(r.code).toBe(0);
    expect(writes).toEqual([]);
    expect(r.text).toContain('Totals: 2 to put back, 0 already back, 0 refused; 2 of 2 backups whole and readable; 1 backup(s) themselves marked as re-read');
    expect(r.text).toMatch(/nyct-bus-bronx\/20270102\.json .*the backup itself is marked as re-read/);
    expect(r.text).not.toMatch(/guelph\/20250830\.json .*the backup itself/);
  });

  it('write puts the old bodies back, keeps the replaced ones, and a second run does nothing', async () => {
    expect((await run(true)).code).toBe(0);
    for (const f of FILES) {
      expect(store.get(f.key)).toBe(f.old);
      expect(store.get(f.backup)).toBe(f.old);
      expect(store.get(replacementBackupKey('CIV-6037', f.key, f.made))).toBe(f.made);
    }
    writes = [];
    const again = await run(true);
    expect(again.text).toContain('0 to put back, 2 already back, 0 refused');
    expect(writes).toEqual([]);
  });

  it.each([
    ['missing', () => { store.delete(FILES[1].backup); }, 'backup missing'],
    ['damaged', () => { store.set(FILES[1].backup, FILES[1].old.replace('10', '11')); }, 'does not match the hash'],
    ['for a file changed since', () => { store.set(FILES[1].key, sidecar('nyct-bus-bronx', '20270102', 5)); }, 'changed since the run'],
  ])('one backup %s refuses the whole run before any write', async (_n, spoil, reason) => {
    spoil();
    const r = await run(true);
    expect(r.code).toBe(1);
    expect(r.text).toContain(reason);
    expect(writes).toEqual([]);
  });

  it('a write needs ATLAS_HISTORY_V2=1', async () => {
    await expect(runSidecarRestore({ argv: ['--run-dir', dir, '--ticket', 'CIV-6037', '--write'], env: {}, makeRemote })).rejects.toThrow('--write refused');
  });

  it('the workflow gives a dry run the read-only keys and runs write mode only beside no data release', () => {
    const wf = load(readFileSync(resolve('.github/workflows/history-restore.yml'), 'utf8')) as { jobs: { restore: { env: Record<string, string>; concurrency: { group: string } } } };
    const { env, concurrency } = wf.jobs.restore;
    for (const k of ['ACCESS_KEY_ID', 'SECRET_ACCESS_KEY']) expect(env[`R2_${k}`]).toBe(`\${{ inputs.mode == 'write' && secrets.R2_${k} || secrets.R2_RO_${k} }}`);
    expect(concurrency.group).toContain("inputs.mode == 'write' && 'atlas-data-release'");
  });
});
