#!/usr/bin/env node
/**
 * CIV-5672 (Atlas-Internal#1735): put this checkout's changes onto main as it is NOW, before a bot pull request step.
 *
 * A data run checks out main when it starts, then waits in the release queue and runs for hours. create-pull-request
 * builds its branch on that checkout's origin/main, which the action never fetches again, so a workflow file merged on
 * main meanwhile came back in the bot's commit as a revert, and GitHub refused the push ("refusing to allow a GitHub App
 * to create or update workflow ... without workflows permission"): refresh run 49220428837 lost its refresh and agency
 * pages pull requests that way (rebuild-release.yml and history-rebuild.yml had changed on main), run 49199012061 its
 * agency pages one.
 *
 *   node .github/scripts/onto-fresh-main.mjs onto [<path> ...]
 *     Saves the working tree's changes (only the paths named, when any) as a commit on HEAD, fetches main, moves this
 *     checkout onto it as branch main and carries the changes over file by file: a three-way merge first; where that
 *     conflicts, a JSON file is merged key by key (rebase-refresh-pr.mjs) and any other file is taken whole. A file main
 *     has since deleted stays deleted. Writes base=, snap= and branch= to $GITHUB_OUTPUT. On a failure after the move it
 *     puts the checkout back as it was and exits 1.
 *   node .github/scripts/onto-fresh-main.mjs back <base> <snap> [<branch>]
 *     Puts the checkout back as it was before `onto` (HEAD at base, the saved changes in the working tree), so the steps
 *     after a pull request step build from the run's own commit.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { applyChangedKeys } from './rebase-refresh-pr.mjs';

const BOT = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
const git = (args, env) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const blob = (rev, file) => {
  const r = spawnSync('git', ['show', `${rev}:${file}`], { maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

/** The working tree's changes (limited to `paths` when given) as one commit on HEAD; HEAD and the index are untouched. */
function snapshot(paths) {
  const dir = mkdtempSync(join(tmpdir(), 'onto-fresh-main-'));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
    git(['read-tree', 'HEAD'], env);
    const named = paths.filter(p => existsSync(p) || blob('HEAD', p) !== null);
    if (!paths.length) git(['add', '-A'], env);
    else if (named.length) git(['add', '-A', '--', ...named], env);
    const tree = git(['write-tree'], env);
    return git([...BOT, 'commit-tree', tree, '-p', 'HEAD', '-m', 'onto-fresh-main snapshot']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Three-way merge of one file's text; null when it conflicts or can't be merged (binary). */
function mergeText(ours, base, theirs) {
  const dir = mkdtempSync(join(tmpdir(), 'onto-fresh-main-merge-'));
  try {
    const [o, b, t] = ['main', 'base', 'snap'].map(n => join(dir, n));
    writeFileSync(o, ours); writeFileSync(b, base); writeFileSync(t, theirs);
    const r = spawnSync('git', ['merge-file', '-p', o, b, t], { maxBuffer: 256 * 1024 * 1024 });
    return r.status === 0 ? r.stdout : null;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** What each changed file becomes on `onto`: a Buffer to write, 'delete', or 'skip'. Exported for the test. */
export function plan(base, snap, onto) {
  const out = [];
  const changed = git(['diff', '--name-status', '--no-renames', base, snap]).split('\n').filter(Boolean).map(l => l.split('\t'));
  for (const [status, file] of changed) {
    const onMain = blob(onto, file);
    if (status === 'D') { out.push([file, onMain === null ? 'skip' : 'delete', 'deleted']); continue; }
    const after = blob(snap, file);
    const before = blob(base, file);
    if (before === null) { out.push([file, after, 'added']); continue; }
    if (onMain === null) { out.push([file, 'skip', 'deleted on main']); continue; }
    const merged = mergeText(onMain, before, after);
    if (merged !== null) { out.push([file, merged, 'merged']); continue; }
    if (file.endsWith('.json')) {
      try {
        const main = onMain.toString('utf8');
        const keyed = applyChangedKeys(JSON.parse(before.toString('utf8')), JSON.parse(after.toString('utf8')), JSON.parse(main));
        out.push([file, Buffer.from(JSON.stringify(keyed, null, 2) + (main.endsWith('\n') ? '\n' : '')), 'merged key by key']);
        continue;
      } catch { /* not JSON on one side: taken whole below */ }
    }
    out.push([file, after, 'taken whole']);
  }
  return out;
}

function back(base, snap, branch) {
  if (branch) git(['checkout', '--quiet', '-f', '-B', branch, snap]);
  else git(['checkout', '--quiet', '-f', '--detach', snap]);
  git(['reset', '--quiet', base]);
}

function onto(paths) {
  const base = git(['rev-parse', 'HEAD']);
  const branch = spawnSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const snap = snapshot(paths);
  git(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
  const fresh = git(['rev-parse', 'refs/remotes/origin/main']);
  const steps = plan(base, snap, fresh);
  try {
    git(['reset', '--quiet', '--hard']);
    git(['checkout', '--quiet', '-f', '-B', 'main', fresh]);
    for (const [file, what] of steps) {
      if (what === 'skip') continue;
      if (what === 'delete') { rmSync(file, { force: true }); continue; }
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, what);
    }
  } catch (err) {
    back(base, snap, branch);
    throw err;
  }
  const counts = {};
  for (const [, , how] of steps) counts[how] = (counts[how] ?? 0) + 1;
  const moved = fresh === base ? 'main has not moved since' : `main moved from ${base.slice(0, 7)}`;
  console.log(`On current main ${fresh.slice(0, 7)} (${moved}); carried ${steps.length} files: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `base=${base}\nsnap=${snap}\nbranch=${branch}\n`);
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'onto') return onto(rest);
  if (mode === 'back' && rest.length >= 2) return back(rest[0], rest[1], rest[2] ?? '');
  console.error('usage: onto-fresh-main.mjs onto [<path> ...] | back <base> <snap> [<branch>]');
  process.exit(2);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
