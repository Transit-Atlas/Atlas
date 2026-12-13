#!/usr/bin/env node
/**
 * CIV-4424: the month decision logs merge with git's union driver, which keeps both branches' new entries but in branch
 * order, so a branch logged yesterday can land above today's entry. This puts each log from December 2026 on back
 * newest first without changing a word: entries are sorted by their date, and entries of the same date keep their order.
 * merge-ready.sh runs it after each merge. `--check` only says which logs are out of order (exit 1).
 *
 * Usage: node scripts/docs/sortDecisions.mjs [--check] [file ...]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// CIV-4572: the logs live in Atlas-Internal (scripts/lib/atlasInternal.ts says where; this plain script repeats its rule).
const DIR = join(process.env.ATLAS_INTERNAL_DIR || join(homedir(), 'Developer/Code/Platforms/Atlas-Internal'), 'docs/product/decisions');
const FIRST = '2026-12.md';

/** The log with its entries newest first: the text before the first entry stays on top, each entry keeps its lines. */
export function sortLog(text) {
  const end = text.match(/\n*$/)[0];
  const lines = text.slice(0, text.length - end.length).split('\n');
  const first = lines.findIndex(l => l.startsWith('### '));
  if (first < 0) return text;
  const entries = [];
  for (const line of lines.slice(first)) {
    if (line.startsWith('### ')) entries.push([line]);
    else entries[entries.length - 1].push(line);
  }
  // Entries are separated by a blank line, which every entry but the last already ends with.
  for (const e of entries) if (e[e.length - 1] !== '') e.push('');
  const dateOf = e => e[0].match(/^### (\d{4}-\d{2}-\d{2})\b/)?.[1] ?? '';
  const sorted = entries.map((e, i) => ({ e, i, d: dateOf(e) })).sort((x, y) => (y.d > x.d) - (y.d < x.d) || x.i - y.i);
  const out = [...lines.slice(0, first), ...sorted.flatMap(s => s.e)];
  out.pop();
  return out.join('\n') + end;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const files = args.filter(a => a !== '--check');
  const targets = files.length ? files : readdirSync(DIR).filter(f => /^\d{4}-\d{2}\.md$/.test(f) && f >= FIRST).map(f => `${DIR}/${f}`);
  let changed = 0;
  for (const file of targets) {
    const text = readFileSync(file, 'utf8');
    const next = sortLog(text);
    if (next === text) continue;
    changed++;
    if (check) console.log(`${file}: entries are not newest first`);
    else { writeFileSync(file, next); console.log(`${file}: sorted newest first`); }
  }
  if (check && changed) process.exit(1);
}
