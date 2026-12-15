#!/usr/bin/env npx tsx
/**
 * CIV-6037: put back the History v2 sidecars one history-rebuild.yml write run replaced, from the backups that run made
 * (history-v2-replaced/<ticket>/..., PRIVATE archive bucket). Run by .github/workflows/history-restore.yml.
 *
 *   npx tsx pipeline/history-v2-restore.ts --run-dir <the write run's artifact> --ticket CIV-6037              dry run (default)
 *   ATLAS_HISTORY_V2=1 npx tsx pipeline/history-v2-restore.ts --run-dir <dir> --ticket CIV-6037 --write       needs Ryan's go
 *
 * The list comes from the run's own upload.txt ("replaced <key> (backup <key>)"), and the body it wrote from its
 * full-rebuild/ folder. Every file is checked before the first write: the backup is there, matches the hash in its name and
 * is that agency's and period's sidecar; the published file is still exactly what the run wrote. One that fails refuses the
 * whole run. A file already back is left alone, so a stopped run can be repeated. Before each write the replaced body is
 * itself kept under history-v2-replaced/<ticket>/ and read back, and the restored body is read back after.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseHistoryV2Sidecar } from '../shared/historyV2Reader.js';
import { assertWriteGate, hasR2Credentials, isEntryPoint, parseFlags, type Env } from './historyPublishLib.js';
import { realRemote, type Remote } from './history-v2-upload.js';
import { replacementBackupKey, sha256Hex } from './historyV2Replace.js';

export interface RestoreItem { key: string; backupKey: string; written: string }

const REPLACED = /\breplaced (history-v2\/([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9_.-]+)\.json) \(backup (history-v2-replaced\/CIV-\d+\/\2\/\3\.([0-9a-f]{16})\.json)\)/g;

/** Every file the run replaced, from each agency's upload.txt, with the body it wrote. Throws on anything missing. */
export function readRunDir(dir: string): RestoreItem[] {
  const uploads = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => /(^|\/)upload\.txt$/.test(f)).sort();
  const items: RestoreItem[] = [];
  for (const f of uploads) {
    const text = readFileSync(resolve(dir, f), 'utf8');
    for (const m of text.matchAll(REPLACED)) {
      const path = resolve(dir, dirname(f), 'rebuilt', 'full-rebuild', m[1]);
      if (!existsSync(path)) throw new Error(`${m[1]}: the body the run wrote is not in its artifact`);
      items.push({ key: m[1], backupKey: m[4], written: readFileSync(path, 'utf8') });
    }
  }
  if (items.length === 0) throw new Error(`no replaced files listed in any upload.txt under ${dir}`);
  if (new Set(items.map(i => i.key)).size !== items.length) throw new Error('a file is listed twice');
  return items.sort((a, b) => a.key.localeCompare(b.key));
}

export type RestoreState = 'restore' | 'already-back' | 'refused';
export interface RestoreCheck { state: RestoreState; reason?: string; backup?: string; marked?: boolean }

/** Whether one file can be put back: its backup is whole and the published file is still what the run wrote. */
export async function checkRestore(remote: Pick<Remote, 'peek'>, item: RestoreItem): Promise<RestoreCheck> {
  const backup = await remote.peek(item.backupKey);
  if (backup == null) return { state: 'refused', reason: `backup missing: ${item.backupKey}` };
  if (!item.backupKey.endsWith(`.${sha256Hex(backup).slice(0, 16)}.json`)) return { state: 'refused', reason: 'the backup does not match the hash in its name' };
  let json: unknown;
  try { json = JSON.parse(backup); } catch { return { state: 'refused', reason: 'the backup is not valid JSON' }; }
  const parsed = parseHistoryV2Sidecar(json);
  if (!parsed.ok) return { state: 'refused', reason: `the backup is not a readable sidecar: ${parsed.error.message}` };
  if (item.key !== `history-v2/${parsed.value.slug}/${parsed.value.periodKey}.json`) return { state: 'refused', reason: 'the backup is another file' };
  const marked = parsed.value.reading !== undefined;
  const current = await remote.peek(item.key);
  if (current === backup) return { state: 'already-back', backup, marked };
  if (current !== item.written) return { state: 'refused', reason: current == null ? 'the published file is missing' : 'the published file changed since the run' };
  return { state: 'restore', backup, marked };
}

/** Puts one file back. Returns an error message, or null when the key holds the backup's body again. */
export async function restoreOne(remote: Remote, ticket: string, item: RestoreItem, backup: string): Promise<string | null> {
  if (!remote.overwrite) return 'this remote cannot overwrite';
  const keep = replacementBackupKey(ticket, item.key, item.written);
  if (await remote.sink.put(keep, item.written) === 'conflict') return `${keep} already holds different content`;
  if (await remote.peek(keep) !== item.written) return `read-back mismatch at ${keep}`;
  if (await remote.peek(item.key) !== item.written) return 'the published file changed after the check; not replaced';
  await remote.overwrite(item.key, backup);
  if (await remote.peek(item.key) !== backup) return `read-back mismatch after writing; ${keep} holds the replaced body`;
  return null;
}

export async function runSidecarRestore(opts: { argv: string[]; env: Env; log?: (line: string) => void; makeRemote?: () => Promise<Remote> }): Promise<number> {
  const log = opts.log ?? (l => console.log(l));
  const { values, bools } = parseFlags(opts.argv, ['--run-dir', '--ticket'], ['--write']);
  const write = bools.has('--write');
  assertWriteGate(write, opts.env);
  const dir = values['--run-dir'];
  const ticket = values['--ticket'];
  if (!dir || !/^CIV-\d+$/.test(ticket ?? '')) throw new Error('Usage: history-v2-restore.ts --run-dir <artifact dir> --ticket CIV-n [--write]');
  if (!opts.makeRemote && !hasR2Credentials(opts.env, 'R2_ARCHIVE_BUCKET_NAME')) throw new Error('the archive bucket credentials are not set');
  const items = readRunDir(resolve(dir));
  const remote = await (opts.makeRemote ?? realRemote)();
  log(write ? `WRITE (${ticket}): putting back ${items.length} file(s)` : `DRY RUN (nothing will be written): ${items.length} file(s)`);
  const checks: RestoreCheck[] = [];
  for (const item of items) {
    const c = await checkRestore(remote, item);
    checks.push(c);
    log(`  ${item.key}  ${c.state}${c.reason ? `: ${c.reason}` : ''}${c.marked ? '  (the backup itself is marked as re-read)' : ''}`);
  }
  const count = (s: RestoreState) => checks.filter(c => c.state === s).length;
  log(`Totals: ${count('restore')} to put back, ${count('already-back')} already back, ${count('refused')} refused; ${checks.filter(c => c.backup != null).length} of ${items.length} backups whole and readable; ${checks.filter(c => c.marked).length} backup(s) themselves marked as re-read`);
  if (count('refused') > 0) { log('REFUSED: nothing was written.'); return 1; }
  if (!write) return 0;
  let done = 0;
  for (const [i, item] of items.entries()) {
    if (checks[i].state !== 'restore') continue;
    const err = await restoreOne(remote, ticket!, item, checks[i].backup!);
    if (err) { log(`STOPPED at ${item.key}: ${err}. ${done} put back before it, later files untouched.`); return 1; }
    done++;
    log(`  put back ${item.key}`);
  }
  log(`Put back ${done} file(s).`);
  return 0;
}

if (isEntryPoint(import.meta.url)) {
  (async () => {
    await import('./loadEnv.js');
    process.exitCode = await runSidecarRestore({ argv: process.argv.slice(2), env: process.env });
  })().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
}
