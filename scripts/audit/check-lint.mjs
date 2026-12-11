#!/usr/bin/env node
/**
 * Hook lint check (CIV-4750): runs ESLint (eslint.config.js) over src/ and shared/. Any error fails (rules-of-hooks).
 * exhaustive-deps warnings that exist today are listed per file in scripts/lint-baseline.json, which may only shrink,
 * like the copied-code baseline: a file with more than its count fails, and a file with fewer fails until the baseline
 * is lowered.
 *
 * Usage:
 *   node scripts/audit/check-lint.mjs            check against the baseline (CI and merge checks, npm run check:lint)
 *   node scripts/audit/check-lint.mjs --list     also print every finding
 *   node scripts/audit/check-lint.mjs --shrink   rewrite the baseline with today's lower counts (never raises one)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BASELINE = join(ROOT, 'scripts', 'lint-baseline.json');
const DEPS_RULE = 'react-hooks/exhaustive-deps';
const args = process.argv.slice(2);

let ESLint;
try {
  ({ ESLint } = await import('eslint'));
} catch {
  console.error('check:lint: ESLint is not installed here. Run npm ci (or npm install) in the main checkout.');
  process.exit(1);
}

const results = await new ESLint({ cwd: ROOT }).lintFiles(['src', 'shared']);
const counts = {};
const errors = [];
for (const result of results) {
  const file = relative(ROOT, result.filePath);
  for (const m of result.messages) {
    const line = `${file}:${m.line} ${m.ruleId ?? 'parse'}: ${m.message}`;
    if (args.includes('--list')) console.log(line);
    if (m.ruleId === DEPS_RULE && m.severity === 1) counts[file] = (counts[file] ?? 0) + 1;
    else errors.push(line);
  }
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const listed = baseline.files ?? {};

if (args.includes('--shrink')) {
  const files = Object.fromEntries(Object.entries(listed).filter(([f]) => counts[f]).map(([f, n]) => [f, Math.min(n, counts[f])]));
  writeFileSync(BASELINE, JSON.stringify({ ...baseline, files }, null, 2) + '\n');
  console.log(`Baseline: ${Object.values(listed).reduce((a, b) => a + b, 0)} -> ${Object.values(files).reduce((a, b) => a + b, 0)} findings.`);
  process.exit(0);
}

const grew = Object.entries(counts).filter(([f, n]) => n > (listed[f] ?? 0)).map(([f, n]) => `${f}: ${n} (baseline ${listed[f] ?? 0})`);
const shrank = Object.entries(listed).filter(([f, n]) => (counts[f] ?? 0) < n).map(([f, n]) => `${f}: ${counts[f] ?? 0} (baseline ${n})`);

for (const e of errors) console.error(`ERROR ${e}`);
if (grew.length) {
  console.error(`New ${DEPS_RULE} findings (run with --list to see them; add the dependency after checking the effect, or say why not):`);
  for (const g of grew) console.error(`  ${g}`);
}
if (shrank.length) {
  console.error('Baseline entries shrank or are gone: run node scripts/audit/check-lint.mjs --shrink and commit the baseline.');
  for (const s of shrank) console.error(`  ${s}`);
}
if (errors.length || grew.length || shrank.length) process.exit(1);
console.log(`No new hook lint findings (${results.length} files, ${Object.values(counts).reduce((a, b) => a + b, 0)} known).`);
