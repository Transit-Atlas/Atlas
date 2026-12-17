// CIV-5074 / guard-list trim: which tests `vitest related` can't find, so they must sit in scripts/ops/guard-tests.txt.
//
// `vitest related <files>` runs every test whose import graph holds one of the files. A test that reads a repo file as
// text is found only when that file is also in its import graph; one that walks the repo, or reads a file it doesn't
// import, is never found from it: that test is a guard. The list must hold every guard (guardReason) and nothing
// `related` already finds (listedWithoutReason), so worker checks run only what they need.
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

// Reads files at all.
const READS = /\breadFileSync\b|\breadFile\b|\breaddirSync\b|\bglobSync\b|\?raw['"]|ls-files|git grep/;
// Walks the repo: git ls-files, a directory walk, a glob, or an only-shrinks baseline.
const WALKS = /ls-files|git grep|expectOnlyShrinks|withFileTypes|import\.meta\.glob|\bglobSync\b|readdirSync[\s\S]*(isDirectory\(\)|recursive: true)/;
// A quoted path to a code, workflow or doc file. JSON is left out: tests that read an agency config or a fixture as input
// are not guards.
const CODE_PATH = /['"`]((?:\.{1,2}\/|[\w.-]+\/)*[\w-][\w.-]*\.(?:tsx?|mjs|cjs|jsx?|css|sh|ya?ml|html|toml|md))['"`]/g;
// Module specifiers (imports and mocks) name code too, but aren't reads.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bvi\.(?:do)?[mM]ock\(\s*|importActual\s*(?:<[^>]*>)?\(\s*|require\(\s*|^import\s+)['"`][^'"`]+['"`]/gm;
const NOT_REPO = /fixtures?|golden|tmp|temp|snapshot/i;
const TOP_DIRS = /^(?:src|shared|scripts|pipeline|workers|api|local-api|config|docs|mcp|\.github|public|types)\//;
// Static imports and re-exports (a `?raw` import is in the graph too), side-effect imports, and literal dynamic imports.
const STATIC_IMPORT = /^[ \t]*(import|export)\b([^;'"`]*?)\bfrom\s*['"`]([^'"`]+)['"`]/gm;
const BARE_IMPORT = /^[ \t]*import\s*['"`]([^'"`]+)['"`]/gm;
const RUNTIME_IMPORT = /@vite-ignore|\bimport\s*\(\s*(?!['"`][^'"`$]*['"`]\s*\))[^)\s]/;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*['"`]([^'"`$]+)['"`]\s*\)/g;
// A file read: the call and its first argument, up to the first top-level comma or the closing bracket.
const READ_CALL = /\b(?:readFileSync|readFile|readdirSync)\s*\(/g;

const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };

/** The repo file `spec` names from `from`, or null (a package, or a path that isn't there). */
function resolveSpec(from, spec) {
  if (!/^\.{1,2}\//.test(spec)) return null;
  const base = normalize(join(dirname(from), spec.replace(/\?.*$/, '')));
  const tries = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base.replace(/\.mjs$/, '.mts'),
    `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, 'index.ts'), join(base, 'index.tsx'), join(base, 'index.js')];
  return tries.find(isFile) ?? null;
}

/** The repo files `file` imports directly (type-only imports left out: they never reach the graph). */
function importsOf(file, text) {
  const specs = [];
  for (const m of text.matchAll(STATIC_IMPORT)) {
    const clause = m[2].trim();
    if (/^type\b/.test(clause)) continue;
    const named = clause.match(/^\{([\s\S]*)\}$/);
    if (named && named[1].split(',').map(s => s.trim()).filter(Boolean).every(s => /^type\b/.test(s))) continue;
    specs.push(m[3]);
  }
  for (const m of text.matchAll(BARE_IMPORT)) specs.push(m[1]);
  for (const m of text.matchAll(DYNAMIC_IMPORT)) specs.push(m[1]);
  return specs.map(s => resolveSpec(file, s)).filter(Boolean);
}

// Each source file's imports are read once, however many tests' graphs pass through it.
const importsCache = new Map();
const fileImports = f => {
  if (!importsCache.has(f)) importsCache.set(f, importsOf(f, readFileSync(f, 'utf8')));
  return importsCache.get(f);
};
const graphs = new Map();
/** Every repo file in the import graph of the test at `entry` (holding `text`), `entry` included. */
export function importGraph(entry, text) {
  if (graphs.has(entry)) return graphs.get(entry);
  const seen = new Set([normalize(entry)]); const stack = importsOf(entry, text);
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (/\.(?:m?[jt]sx?|cjs|mts)$/.test(f) && !f.includes('node_modules')) stack.push(...fileImports(f));
  }
  graphs.set(entry, seen);
  return seen;
}

/** The text of each read call's first argument. */
function readArgs(text) {
  const out = [];
  for (const m of text.matchAll(READ_CALL)) {
    let depth = 0, i = m.index + m[0].length, arg = '';
    for (; i < text.length; i++) {
      const c = text[i];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
      else if (c === ',' && depth === 0) break;
      arg += c;
    }
    out.push(arg.trim());
  }
  return out;
}

// A read whose path is spelled out: a string, or join/resolve of the test's folder (or the root) and strings.
const LITERAL = /^(['"`])[^'"`$]*\1$/;
const JOINED = /^(?:path\.)?(?:join|resolve)\(\s*(?:(?:import\.meta\.dirname|__dirname|process\.cwd\(\)|ROOT|root|REPO|repo)\s*,\s*)?((?:(['"`])[^'"`$]*\3\s*,?\s*)+)\)$/;

/**
 * Whether every file `text` reads is a path written out in the test, so the reads can be checked against its import
 * graph. A read of a variable, a helper's argument or a built path isn't: such a test may stay listed (unknown reads).
 */
export function readsAreSpelledOut(text) {
  return readArgs(text).every(a => LITERAL.test(a) || JOINED.test(a));
}

/** The repo code/doc paths `text` names outside its imports, each with the files it may be. */
function namedPaths(path, text, rootFiles) {
  const relative = /import\.meta\.(?:dirname|url)|__dirname/.test(text);
  return [...text.replace(SPECIFIER, '').matchAll(CODE_PATH)].map(m => m[1]).filter(p => !NOT_REPO.test(p))
    .filter(p => TOP_DIRS.test(p) || /^\.{1,2}\//.test(p) || (!p.includes('/') && (rootFiles.has(p) || relative)))
    .map(p => ({ p, files: [normalize(p), normalize(join(dirname(path), p))] }));
}

/**
 * Why `path` (a test holding `text`) is a guard `vitest related` can't find, or null when it isn't one: it walks the
 * repo, or names a repo file it doesn't import. A file it imports is found by `related` and makes no guard.
 */
export function guardReason(path, text, rootFiles) {
  // import() of a built path (workersCopies-5350 loads the Workers that way) never reaches the graph either.
  if (RUNTIME_IMPORT.test(text)) return 'imports code by a path built at run time';
  if (!READS.test(text)) return null;
  if (WALKS.test(text)) return 'walks the repo';
  const outside = namedPaths(path, text, rootFiles).find(({ files }) => !files.some(f => importGraph(path, text).has(f)));
  return outside ? `reads ${outside.p}, which it doesn't import` : null;
}

/** The file each spelled-out read names (any kind of file), from the test's folder or the repo root. */
function spelledOutReads(path, text) {
  return readArgs(text).flatMap(a => {
    const lit = a.match(LITERAL);
    if (lit) return [normalize(a.slice(1, -1))];
    const j = a.match(JOINED);
    if (!j) return [];
    const parts = [...j[1].matchAll(/(['"`])([^'"`$]*)\1/g)].map(x => x[2]);
    const fromDir = /import\.meta\.dirname|__dirname/.test(a);
    return [normalize(join(fromDir ? dirname(path) : '.', ...parts))];
  });
}

/**
 * Why a listed test may stay listed, or null when `related` finds it: a guard, a read it can't be checked for (a path
 * built at run time), or a spelled-out read of any repo file it doesn't import (an agency config as much as source).
 */
export function listReason(path, text, rootFiles) {
  const why = guardReason(path, text, rootFiles);
  if (why) return why;
  if (!READS.test(text)) return null;
  if (!readsAreSpelledOut(text)) return 'reads paths built at run time';
  const outside = spelledOutReads(path, text).find(f => !NOT_REPO.test(f) && !importGraph(path, text).has(f));
  return outside ? `reads ${outside}, which it doesn't import` : null;
}

/** The listed paths: one per line; blank lines and # comments skipped. */
export function readGuardList(text) {
  return text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
}

