#!/usr/bin/env node
// CIV-7198: which tests read a changed file that isn't code. `vitest related` follows imports of code, so a merge that only
// changed data (a config file, a fixture) ran no test that reads it. Nothing here is a kept list: each test's import graph
// is followed (guardReach.mjs) and the paths written in the files that read are matched against the changed file.
//
//   node scripts/ops/testsReading.mjs <file>...    prints "test <path>" for each test to run, and "untied <file>" for a
//                                                  changed file no test surely reads (the merge then runs every test).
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

/** Whether a path that names `target` (see names) can only mean that file, or a folder whose files are listed. A bare word
    such as "config" or "index.json" also names files elsewhere: it is enough to run the test, not to say the file is read
    (CIV-7301). `only(folder)` says whether one folder in the repo has that name. */
export function pins(path, target, lists, only) {
  if (path === target) return true;
  if (!path.includes('/')) return lists && path === basename(dirname(target)) && dirname(target).includes('/') && only(path);
  return target.endsWith(`/${path}`) || lists;
}

/** Whether one folder in the repo has a given name, leaving out `target`: a test can't mean a folder that is new with it. */
function onlyFolder(tracked, target) {
  const folders = new Set(), names = new Map();
  for (const f of tracked) if (f !== target) for (let p = dirname(f); p !== '.' && !folders.has(p); p = dirname(p)) folders.add(p);
  for (const p of folders) names.set(basename(p), (names.get(basename(p)) ?? 0) + 1);
  return name => names.get(name) === 1;
}

/** The scripts behind the checks every merge runs (check_head in merge-batch-lib.sh): a file one of them reads is checked
    without a test, such as the line-count and lint baselines. */
function mergeChecks() {
  const lib = readFileSync('scripts/ops/merge-batch-lib.sh', 'utf8');
  const npm = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
  const commands = [...lib.matchAll(/^\s*run "\$heavy" (.*?) \|\|/gm)].map(([, c]) => npm[/^npm run (?:-s )?(\S+)/.exec(c)?.[1]] ?? c);
  return [...new Set(commands.flatMap(c => c.match(/\b[\w./-]+\.m?[jt]s\b/g) ?? []))].filter(f => existsSync(f));
}

/** The tests that read each of `changed`, and the changed files none is sure to read. */
export function testsReading(changed, tests, tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean)) {
  const run = new Set(), untied = [];
  const graphs = tests.map(t => [t, importGraph(t, readFileSync(t, 'utf8'))]);
  const checked = new Set(mergeChecks().flatMap(f => [...importGraph(f, readFileSync(f, 'utf8'))]));
  for (const target of changed.map(f => normalize(f))) {
    const only = onlyFolder(tracked, target);
    // A snapshot belongs to the test it is named after.
    const own = target.endsWith('.snap') ? target.replace('__snapshots__/', '').slice(0, -'.snap'.length) : '';
    let tied = tests.includes(own) || [...checked].some(f => pathsOf(f).paths.includes(target));
    if (tests.includes(own)) run.add(own);
    for (const [test, graph] of graphs) {
      if (graph.has(target)) { run.add(test); tied = true; continue; }
      for (const f of graph) {
        const { paths, lists } = pathsOf(f);
        const hits = paths.filter(p => names(p, target, lists));
        if (hits.length) run.add(test);
        if (hits.some(p => pins(p, target, lists, only))) tied = true;
      }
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
