#!/usr/bin/env node
/**
 * Source-file size check (CIV-4115): fails when a source file passes its limit, the larger of its baseline count and
 * NEW_FILE_CAP (new files: the cap). scripts/line-counts-baseline.json lists
 * every file's lines as of today and may only shrink, like scripts/duplicates-baseline.json.
 *
 * Source = tracked .ts/.tsx/.js/.mjs files in src/, shared/, pipeline/, scripts/, api/, local-api/, workers/ and the root,
 * without tests (as in check-duplicates.mjs), .d.ts, __fixtures__ and generated data.
 *
 * Usage:
 *   node scripts/audit/check-line-counts.mjs           check against the baseline (CI, npm run check:line-counts)
 *   node scripts/audit/check-line-counts.mjs --update  lower the baseline to today's counts and drop deleted files (merges run it)
 *                                                      (never raises a count or adds a file)
 *   node scripts/audit/check-line-counts.mjs --rebuild today's counts become the baseline, new files included: only
 *                                                      the manager runs it, at merge time on main, never a work branch
 * A split shrinks its old file and adds new files under NEW_FILE_CAP, so it passes without touching the baseline.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEW_FILE_CAP, compareLineCounts, lowerBaseline } from './lineGuardLogic.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const BASELINE = join(ROOT, 'scripts', 'line-counts-baseline.json');
/** --update's exit when the counts were lowered but a file is still over; node's own crash exits 1 (CIV-6660). */
const STILL_OVER = 3;
const DIRS = ['src', 'shared', 'pipeline', 'mcp', 'scripts', 'api', 'local-api', 'workers'];

const isSource = f => {
  if (!/\.(ts|tsx|js|mjs)$/.test(f) || /\.d\.ts$/.test(f) || /\.(test|spec)\.[a-z]+$/.test(f)) return false;
  if (/(^|\/)(__tests__|__fixtures__|node_modules|dist|public)\//.test(f)) return false;
  const top = f.split('/')[0];
  return !f.includes('/') || DIRS.includes(top); // root files, or a listed folder
};

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 1 << 28 }).toString().split('\0').filter(Boolean);
const found = {};
for (const f of tracked.filter(isSource).sort()) {
  const text = readFileSync(join(ROOT, f), 'utf8');
  found[f] = text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

const listed = JSON.parse(readFileSync(BASELINE, 'utf8')).files ?? {};

// The manager's merge-time step: today's counts become the baseline, new files included. Never run on a work branch.
if (process.argv.includes('--rebuild')) {
  writeFileSync(BASELINE, JSON.stringify({ note: JSON.parse(readFileSync(BASELINE, 'utf8')).note, files: found }, null, 2) + '\n');
  console.log(`Baseline rebuilt: ${Object.keys(found).length} files.`);
  process.exit(0);
}

if (process.argv.includes('--update')) {
  const kept = lowerBaseline(found, listed);
  const { grew, tooBig } = compareLineCounts(found, listed);
  writeFileSync(BASELINE, JSON.stringify({ note: JSON.parse(readFileSync(BASELINE, 'utf8')).note, files: kept }, null, 2) + '\n');
  console.log(`Baseline lowered: ${Object.keys(listed).length} -> ${Object.keys(kept).length} files.`);
  if (grew.length || tooBig.length) { console.error(`${grew.length + tooBig.length} file(s) are still over: --update never raises the baseline.`); process.exit(STILL_OVER); }
  process.exit(0);
}

const { grew, tooBig, shrank, gone } = compareLineCounts(found, listed);
if (shrank.length || gone.length) console.log(`${shrank.length} file(s) shrank and ${gone.length} are gone; the merge lowers the baseline (CIV-5077).`);
if (grew.length || tooBig.length) {
  if (grew.length) {
    console.error(`Files grew past their baseline (${grew.length}): split the new code into its own file instead of growing these.`);
    for (const { file, now, was } of grew) console.error(`  ${file}: ${now} lines (baseline ${was})`);
  }
  if (tooBig.length) {
    console.error(`New files over ${NEW_FILE_CAP} lines (${tooBig.length}): split them. A moved file keeps its old count only if its baseline entry is renamed by hand.`);
    for (const { file, now } of tooBig) console.error(`  ${file}: ${now} lines`);
  }
  process.exit(1);
}
console.log(`No source file grew (${Object.keys(found).length} files, new files capped at ${NEW_FILE_CAP} lines).`);
