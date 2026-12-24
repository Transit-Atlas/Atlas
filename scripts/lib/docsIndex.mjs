#!/usr/bin/env node
/**
 * CIV-6134 (tmp-known/fixes.md item 6): the one docs-index check, shared by Atlas and Atlas-Internal instead of copied.
 * Atlas's guard test (scripts/__tests__/docsIndex.test.ts) imports this file. Atlas-Internal runs this same file in
 * its own workflow (the template kept at scripts/ci/atlasInternalDocsIndexWorkflow.yml here): that workflow checks
 * out public Atlas at its default branch, next to its own push, and runs this file with plain node, so a doc added
 * in Atlas-Internal without its index row fails that push and names the row, instead of failing another repo's
 * merge check. No secrets, no dependencies, and no code from the push being checked beyond the docs themselves.
 *
 *   node scripts/lib/docsIndex.mjs [repoRoot]   default repoRoot: the current folder. Exit 1, naming each problem.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Relative link targets in a repo's docs/README.md, resolved from its repo root, fragments removed. */
export function indexLinks(repoRoot) {
  const indexPath = path.join(repoRoot, 'docs', 'README.md');
  const targets = [];
  for (const match of readFileSync(indexPath, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = match[1];
    if (/^[a-z]+:/i.test(raw) || raw.startsWith('#')) continue;
    const file = raw.split('#')[0];
    if (!file) continue;
    targets.push(path.relative(repoRoot, path.resolve(path.dirname(indexPath), file)));
  }
  return targets;
}

/** The decision files are indexed by DECISIONS.md and decisions/README.md (decisionsSplit.test.ts checks those links). */
export function isDecisionFile(file) {
  return file.startsWith('docs/product/decisions/') && file !== 'docs/product/decisions/README.md';
}

/** Docs in `files` (repo-relative paths, already narrowed to the caller's scope) with no row in docs/README.md. */
export function missingIndexRows(repoRoot, files) {
  const linked = new Set(indexLinks(repoRoot));
  return files.filter(f => f !== 'docs/README.md' && !isDecisionFile(f) && !linked.has(f));
}

/** Link targets in docs/README.md that name a file which is not there. */
export function brokenIndexLinks(repoRoot) {
  return indexLinks(repoRoot).filter(target => !existsSync(path.join(repoRoot, target)));
}

/** Every markdown file under a repo's docs/, repo-relative. */
export function docsMarkdownFiles(repoRoot) {
  const docsDir = path.join(repoRoot, 'docs');
  const walk = dir => readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : name.endsWith('.md') ? [path.relative(repoRoot, p)] : [];
  });
  return walk(docsDir);
}

/** The CLI's problems for a repo root: a missing row per unindexed doc, then each broken index link. */
export function docsIndexProblems(repoRoot, files = docsMarkdownFiles(repoRoot)) {
  return [
    ...missingIndexRows(repoRoot, files).map(f => `Add a row to docs/README.md for: ${f}`),
    ...brokenIndexLinks(repoRoot).map(f => `Broken link in docs/README.md: ${f}`),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const repoRoot = path.resolve(process.argv[2] || '.');
  const indexPath = path.join(repoRoot, 'docs', 'README.md');
  if (!existsSync(indexPath)) {
    console.error(`docsIndex: ${indexPath} does not exist, so no doc can have a row.`);
    process.exit(1);
  }
  const problems = docsIndexProblems(repoRoot);
  if (problems.length) {
    console.error(`docsIndex (CIV-6134):\n${problems.map(p => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('docsIndex: every doc under docs/ has a row in docs/README.md and every link in it resolves.');
}
