#!/usr/bin/env node
// CIV-7198: which tests read a changed file that isn't code. `vitest related` follows imports of code, so a merge that only
// changed data (a config file, a fixture) ran no test that reads it. Nothing here is a kept list: each test's import graph
// is followed (guardReach.mjs) and the paths written in the files that read are matched against the changed file.
//
//   node scripts/ops/testsReading.mjs <file>...    prints "test <path>" for each test to run, and "untied <file>" for a
//                                                  changed file no test can be tied to (the merge then runs every test).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { escapeRegExp } from '../../shared/escapeRegExp.ts';
import { importGraph } from './guardReach.mjs';

const READS = /\breadFileSync\b|\breadFile\b|\breaddirSync\b|\bglobSync\b|\?raw['"]|ls-files|git grep|\bcreateReadStream\b/;
// A quoted string, or a template's own text between its ${...} parts.
// Lists a folder's files, so a folder's name alone reads what is in it.
const LISTS = /\breaddirSync\b|\breaddir\b|\bglobSync\b|ls-files|git grep|import\.meta\.glob/;
const STRINGS = /'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`([^`]*)`/g;
// join('a', 'b') and resolve(dir, 'a', 'b') spell one path in pieces.
const JOINS = /\b(?:join|resolve)\(([^()]*(?:\([^()]*\))?[^()]*)\)/g;

/** The paths a file's text writes out, from the repo root and from the file's own folder. */
function written(file, text) {
  const raw = [];
  for (const m of text.matchAll(STRINGS)) raw.push(...(m[1] ?? m[2] ?? m[3]).split(/\$\{[^}]*\}|\s+/));
  for (const m of text.matchAll(JOINS)) {
    const parts = [...m[1].matchAll(STRINGS)].map(x => x[1] ?? x[2] ?? x[3]);
    if (parts.length > 1) raw.push(parts.join('/'));
  }
  const out = new Set();
  for (const s of raw) {
    const p = s.replace(/\?.*$/, '').replace(/^\/+|\/+$/g, '');
    if (!p || /[^\w./@*-]/.test(p)) continue;
    out.add(normalize(p));
    if (/^\.\.?\//.test(p)) out.add(normalize(join(dirname(file), p)));
  }
  return out;
}

const cache = new Map();
const pathsOf = file => {
  if (!cache.has(file)) {
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { /* a file in a graph that isn't readable names nothing */ }
    const reads = /\.(?:[mc]?[jt]sx?)$/.test(file) && READS.test(text);
    cache.set(file, { paths: reads ? [...written(file, text)].filter(p => p !== '.' && p !== '..') : [], lists: LISTS.test(text) });
  }
  return cache.get(file);
};

/** Whether a written path names `target`: the file itself, its name, or a folder holding it. */
export function names(path, target, lists) {
  if (path === target || path === basename(target)) return true;
  if (path.includes('/') && (target.endsWith(`/${path}`) || target.startsWith(`${path}/`) || dirname(target).endsWith(`/${path}`))) return true;
  // A glob counts only with a folder in it: a bare "*" or "*.json" says nothing about which files are read.
  if (path.includes('*') && !/[\w-]\/.*\*|\*.*\/[\w-]/.test(path)) return false;
  // Every other character is itself (CIV-7260): the shared escape covers them all, then its escaped stars become the glob's.
  if (path.includes('*')) return new RegExp(`(^|/)${escapeRegExp(path).replace(/\\\*\\\*\/?/g, '\u0000').replace(/\\\*/g, '[^/]*').replace(/\u0000/g, '(?:.*/)?')}$`).test(target);
  // One folder name ties only for a file that lists folders: the folder right around the file, or one at the repo root.
  return lists && (path === basename(dirname(target)) || target.startsWith(`${path}/`));
}

/** The tests that read each of `changed`, and the changed files none does. */
export function testsReading(changed, tests) {
  const run = new Set(), untied = [];
  const graphs = tests.map(t => [t, importGraph(t, readFileSync(t, 'utf8'))]);
  for (const target of changed.map(f => normalize(f))) {
    let tied = false;
    for (const [test, graph] of graphs) {
      if (graph.has(target) || [...graph].some(f => { const { paths, lists } = pathsOf(f); return paths.some(p => names(p, target, lists)); })) { run.add(test); tied = true; }
    }
    if (!tied) untied.push(target);
  }
  return { tests: [...run].sort(), untied };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tests = execFileSync('git', ['ls-files', '*.test.ts', '*.test.tsx'], { encoding: 'utf8' }).split('\n').filter(f => f && existsSync(f));
  const { tests: run, untied } = testsReading(process.argv.slice(2), tests);
  for (const t of run) console.log(`test ${t}`);
  for (const f of untied) console.log(`untied ${f}`);
}
