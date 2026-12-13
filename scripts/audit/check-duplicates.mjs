#!/usr/bin/env node
/**
 * Copied code check: fails when src/, shared/, pipeline/ or scripts/ gains a block of code copied from another file (Ryan,
 * 2026-11-17, on MapApp's own top bar and a pill group copied from PillGroup: shared components are reused,
 * never copied). Copies that exist today are listed in scripts/duplicates-baseline.json, which may only shrink,
 * like the rules boundary allowlist: a new copied pair, or a listed pair that grows, fails; a pair that shrank or is
 * gone passes, and the merge lowers the baseline (CIV-5077).
 *
 * How it matches: each file's code lines, with comments, blank lines, imports and lines of only brackets left
 * out, strings read as "s" and numbers as 0, so a copy with changed labels or sizes still matches. A copy is
 * WINDOW such lines in a row that appear the same in two places.
 *
 * Usage:
 *   node scripts/audit/check-duplicates.mjs            check against the baseline (CI, npm run check:duplicates)
 *   node scripts/audit/check-duplicates.mjs --top 10   also list the largest copied pairs
 *   node scripts/audit/check-duplicates.mjs --seed-window  one-time (CIV-5217): list today's pairs at the new window
 *   node scripts/audit/check-duplicates.mjs --shrink   rewrite the baseline without pairs that are gone or smaller
 *                                                 (never adds or raises a pair)
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
// pipeline/ and scripts/ since CIV-4276: their copies (zip reading, audit options) were only found by hand.
const DIRS = ['src', 'shared', 'pipeline', 'mcp', 'scripts'];
/** Data tables (agency lists, service areas; shared/onDemand since CIV-3189): rows look alike by design. Test
 * fixtures and test folders are not product code. */
const SKIP_DIRS = new Set(['src/data', 'shared/onDemand', 'scripts/__fixtures__', 'scripts/research/coverage-grid/test']);
const BASELINE = join(ROOT, 'scripts', 'duplicates-baseline.json');
/** Code lines in a row that make a copy. CIV-5217: 6 (was 10), so a short helper copied whole is caught too. */
const WINDOW = 6;

const files = dir => readdirSync(join(ROOT, dir)).flatMap(name => {
  const rel = join(dir, name);
  if (name === 'node_modules' || name === '__tests__' || name.startsWith('.') || SKIP_DIRS.has(rel)) return [];
  if (statSync(join(ROOT, rel)).isDirectory()) return files(rel);
  return /\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [rel] : [];
});

/** A file's code lines, normalized, each with its line number. */
function codeLines(file) {
  const text = readFileSync(join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ''));
  const out = [];
  // CIV-5217: inside a multi-line import or re-export list ("import {" ... "} from"), every line is a name, not code.
  let inImportList = false;
  text.split('\n').forEach((raw, i) => {
    let line = raw.replace(/(^|[^:'"`])\/\/.*$/, '$1').trim();
    if (inImportList) { if (/^\}.*\bfrom\b/.test(line)) inImportList = false; return; }
    if (/^(import|export)( type)? \{[^}]*$/.test(line)) { inImportList = true; return; }
    if (!line || /^(import|export \* from|export \{[^}]*\} from)\b/.test(line) || /^[\s{}()[\];,<>/]*$/.test(line)) return;
    // CIV-5217: a console line (a report's or a script's output) is wording, not logic: runs of them read alike in any two
    // scripts (build-pmtiles-incremental's report and find-mdb-feed's matches).
    if (/^console\.(log|error|warn|info)\(.*\);?$/.test(line)) return;
    line = line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '"s"').replace(/-?\b\d+(\.\d+)?\b/g, '0').replace(/\s+/g, ' ');
    // CIV-5217: a bare message string, one piece of a long error or note ("s" +, "s",), is wording, not code.
    if (/^"s"( \+)?,?$/.test(line)) return;
    // Lines of only values (coordinates, number tables, string lists) are data, not code: a table is not a copy.
    if (/^[\s{}()[\];,0"s:.-]*$/.test(line)) return;
    // So are properties set to a value in a config record (slug: "s", routeIds: ["s"], "s": { "s": 0 }).
    if (/^"?[\w$]+"?\??: [\s{}()[\];,0"s:.-]*$/.test(line)) return;
    // CIV-5217: and so is a row of keys set to literal values written inline ({ size: 0, row: 0 }, { file: "s", link: null }):
    // a layout table or a list of entries, data like the one-key rows above.
    if (/[\w$]+\??:/.test(line) && /^[\s{}()[\];,0"s:.-]*$/.test(line.replace(/[\w$]+\??:/g, ':').replace(/\b(null|true|false|undefined)\b/g, '0'))) return;
    out.push({ line, n: i + 1 });
  });
  return out;
}

const all = DIRS.filter(d => existsSync(join(ROOT, d))).flatMap(files).sort();
const windows = new Map(); // hash -> [{ file, at }]
const lines = new Map();
for (const file of all) {
  const code = codeLines(file);
  lines.set(file, code);
  for (let at = 0; at + WINDOW <= code.length; at++) {
    const h = createHash('sha1').update(code.slice(at, at + WINDOW).map(c => c.line).join('\n')).digest('base64');
    (windows.get(h) ?? windows.set(h, []).get(h)).push({ file, at });
  }
}

// Each pair of files: the code lines of the first that are inside a copy of the second, and where.
const pairs = new Map();
for (const places of windows.values()) {
  if (places.length < 2 || places.length > 6) continue; // a window repeated everywhere is boilerplate, not a copy
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      let [a, b] = [places[i], places[j]];
      if (a.file === b.file && Math.abs(a.at - b.at) < WINDOW) continue;
      if (a.file > b.file) [a, b] = [b, a];
      const key = `${a.file} <> ${b.file}`;
      const p = pairs.get(key) ?? pairs.set(key, { a: a.file, b: b.file, covered: new Set(), first: [Infinity, Infinity] }).get(key);
      for (let k = 0; k < WINDOW; k++) p.covered.add(a.at + k);
      const la = lines.get(a.file)[a.at].n, lb = lines.get(b.file)[b.at].n;
      if (la < p.first[0]) p.first = [la, lb];
    }
  }
}
const found = Object.fromEntries([...pairs].map(([k, p]) => [k, p.covered.size]).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])));

// CIV-3616 (refactor Phase 0, CIV-3534 §3): short helpers copied whole fall under WINDOW, so the same function body in
// two files is checked on its own (publicTierIndex-style tier lookups). Bodies are compared with the function's own
// name taken out, strings as "s", whitespace dropped; numbers are kept, so helpers that differ only by a limit don't
// match. Plus the Live gap rule (bunched under the cut-off, gapped over the factor times the scheduled gap) written out
// as a comparison instead of read from one function. Both are counts that may only shrink.
const FUNCTION_DIRS = ['src', 'shared', 'pipeline', 'mcp', 'scripts', 'local-api', 'workers'];
const MIN_BODY_CHARS = 80;
const sourceText = file => readFileSync(join(ROOT, file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, '')).replace(/(^|[^:'"`\w\\])\/\/.*$/gm, '$1');
/** The text from an opening brace to its match (strings and templates skipped roughly), or null. */
function braced(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') { const end = text.indexOf(ch, i + 1); if (end < 0) return null; i = end; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(open, i + 1);
  }
  return null;
}
const functionFiles = FUNCTION_DIRS.flatMap(d => { try { return files(d); } catch { return []; } })
  .filter(f => ![...SKIP_DIRS].some(d => f.startsWith(d + '/'))).sort();
const bodies = new Map(); // normalized body -> [{ file, name }]
const gapRule = {};
const GAP_RULE = /[<>]=?\s*(?:BUNCHED_GAP_SEC|\w*bunchedWithinMin\w*\s*\*\s*60)\b|>\s*(?:GAPPED_FACTOR|\w*\.gappedFactor)\s*\*/;
const GAP_RULE_HOME = 'shared/rules/live.ts'; // isBunchedGap / isLongGap, the one comparison every reader uses (CIV-3617)
for (const file of functionFiles) {
  const text = sourceText(file);
  for (const m of text.matchAll(/(?:function\s+(\w+)\s*(?:<[^>]*>)?\s*\([^)]*\)[^{=;]*\{|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>\s*\{)/g)) {
    const name = m[1] ?? m[2];
    const body = braced(text, m.index + m[0].length - 1);
    if (!body) continue;
    const norm = body.replace(new RegExp(`\\b${name}\\b`, 'g'), 'SELF').replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '"s"').replace(/\s+/g, '');
    if (norm.length < MIN_BODY_CHARS) continue;
    (bodies.get(norm) ?? bodies.set(norm, []).get(norm)).push({ file, name });
  }
  if (file !== GAP_RULE_HOME) {
    const n = text.split('\n').filter(l => GAP_RULE.test(l)).length;
    if (n) gapRule[file] = n;
  }
}
const sameFunctions = Object.fromEntries([...bodies.values()]
  .filter(at => new Set(at.map(a => a.file)).size > 1)
  .map(at => [at.map(a => `${a.file}#${a.name}`).sort().join(' = '), at.length])
  .sort((x, y) => x[0].localeCompare(y[0])));

const args = process.argv.slice(2);
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const listed = baseline.pairs ?? {};
const listedFunctions = baseline.functions ?? {};
const listedGapRule = baseline.gapRule ?? {};
const shrinkCounts = (was, now) => Object.fromEntries(Object.entries(was).filter(([k]) => now[k] != null).map(([k, v]) => [k, Math.min(v, now[k])]));

if (args.includes('--seed-functions')) {
  // One-time: list today's copied functions and gap-rule copies (CIV-3616). Never touches the pairs.
  writeFileSync(BASELINE, JSON.stringify({ ...baseline, functions: sameFunctions, gapRule }, null, 2) + '\n');
  console.log(`Seeded ${Object.keys(sameFunctions).length} copied functions, ${Object.keys(gapRule).length} gap-rule files.`);
  process.exit(0);
}

if (args.includes('--seed-pipeline-scripts')) {
  // One-time (CIV-4276): list today's copies that touch pipeline/ or scripts/. Never adds a src/ or shared/ copy.
  const touches = k => /(^|[ =<>#])(pipeline|scripts)\//.test(k);
  const add = (was, now) => ({ ...was, ...Object.fromEntries(Object.entries(now).filter(([k]) => was[k] == null && touches(k))) });
  const next = { ...baseline, pairs: add(listed, found), functions: add(listedFunctions, sameFunctions), gapRule: add(listedGapRule, gapRule) };
  writeFileSync(BASELINE, JSON.stringify(next, null, 2) + '\n');
  console.log(`Seeded ${Object.keys(next.pairs).length} pairs, ${Object.keys(next.functions).length} functions, ${Object.keys(next.gapRule).length} gap-rule files.`);
  process.exit(0);
}

if (args.includes('--seed-window')) {
  // One-time (CIV-5217): the window went from 10 to 6 lines, so today's pairs are measured again at 6. Lists every pair
  // found now; functions and gap-rule copies (not window-based) are kept as they are.
  writeFileSync(BASELINE, JSON.stringify({ ...baseline, note: `${baseline.note} Pairs measured again at a 6-line window (2026-12-13, CIV-5217).`, pairs: found }, null, 2) + '\n');
  console.log(`Seeded ${Object.keys(found).length} pairs at the ${WINDOW}-line window.`);
  process.exit(0);
}

if (args.includes('--shrink')) {
  const kept = Object.fromEntries(Object.entries(listed).filter(([k]) => found[k] != null).map(([k, v]) => [k, Math.min(v, found[k])]));
  writeFileSync(BASELINE, JSON.stringify({ ...baseline, pairs: kept, functions: shrinkCounts(listedFunctions, sameFunctions), gapRule: shrinkCounts(listedGapRule, gapRule) }, null, 2) + '\n');
  console.log(`Baseline: ${Object.keys(listed).length} -> ${Object.keys(kept).length} pairs.`);
  process.exit(0);
}

const top = args.includes('--top') ? Number(args[args.indexOf('--top') + 1] ?? 10) : 0;
if (top) {
  for (const [k, n] of Object.entries(found).slice(0, top)) {
    const p = pairs.get(k);
    console.log(`${String(n).padStart(4)} lines  ${p.a}:${p.first[0]}  <>  ${p.b}:${p.first[1]}`);
  }
}

const grew = (now, was) => Object.entries(now).filter(([k, n]) => was[k] == null || n > was[k]);
const functionProblems = grew(sameFunctions, listedFunctions);
const gapRuleProblems = grew(gapRule, listedGapRule);
if (functionProblems.length) {
  console.error(`Copied functions (${functionProblems.length}): import the existing one instead of writing it again.`);
  for (const [k, n] of functionProblems) console.error(`  ${n} copies: ${k}`);
}
if (gapRuleProblems.length) {
  console.error(`Live gap rule written out (${gapRuleProblems.length}): use isBunchedGap / isLongGap (${GAP_RULE_HOME}) instead of comparing with the cut-offs.`);
  for (const [k, n] of gapRuleProblems) console.error(`  ${k}: ${n}${listedGapRule[k] != null ? ` (was ${listedGapRule[k]})` : ''}`);
}
const problems = Object.entries(found).filter(([k, n]) => listed[k] == null || n > listed[k]);
// The baseline may only shrink (CIV-4276). One-way since CIV-5077: a listed copy that shrank or is gone passes, and the
// merge lowers the baseline (scripts/ops/shrink-baselines.sh runs --shrink), so the room it leaves is never refilled.
const stale = (was, now) => Object.keys(was).filter(k => now[k] == null || now[k] < was[k]);
const shrinkable = [...stale(listed, found), ...stale(listedFunctions, sameFunctions), ...stale(listedGapRule, gapRule)];
if (shrinkable.length) console.log(`${shrinkable.length} baseline entr${shrinkable.length === 1 ? 'y' : 'ies'} shrank or are gone; the merge lowers the baseline.`);
if (!problems.length && (functionProblems.length || gapRuleProblems.length)) process.exit(1);
if (problems.length) {
  console.error(`Copied code (${problems.length}): reuse the shared component or function instead of copying it.`);
  for (const [k, n] of problems) {
    const p = pairs.get(k);
    console.error(`  ${n} lines${listed[k] != null ? ` (was ${listed[k]})` : ''}: ${p.a}:${p.first[0]} <> ${p.b}:${p.first[1]}`);
  }
  process.exit(1);
}
console.log(`No new copied code (${all.length} files, ${Object.keys(listed).length} known pairs).`);
