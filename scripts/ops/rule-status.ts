#!/usr/bin/env node
/**
 * CIV-7396: keeps the settled rules' Status: lines (ruleStatus.ts) true. Plain node 24 runs it.
 *
 *   node scripts/ops/rule-status.ts check [<Atlas-Internal checkout>] [--main <ref>] [--open CIV-1,CIV-2]
 *       compares every line with main, and checks how the Scope: and Decided by: lines are written (CIV-8056: they stopped a
 *       push of main before anyone was told); exit 1 when one is wrong. Atlas-Internal's daily job runs it. With no checkout
 *       named it reads GitHub's copy, since the shared checkout can be behind. (Closed items with unmerged work: CIV-7417.)
 *   node scripts/ops/rule-status.ts merged <before> <after> [--open CIV-1,CIV-2]
 *       after a merge: writes "on main since" for the items it finishes and pushes that to Atlas-Internal's main. Where every
 *       commit says "Visible: no" it may only prepare the rule, so the line stays "not on main yet" and names the merge
 *       (CIV-8056); --done CIV-1 says the rule is whole. An item
 *       in --open merged with something left, so its lines are named for a person to settle; check --open passes over them.
 *
 * Output can be public: it names files, lines and item numbers, never a rule's title.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { atlasInternalDir } from '../lib/atlasInternal.ts';
import { arg } from '../lib/cliArg.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { decidedByProblems, ruleScopeProblems } from './ruleScopeCheck.mjs';
import { disagreements, itemsFinished, markMerged, readStatus, saysNothingVisible, statusLines, statusProblems, type Merged } from './ruleStatus.ts';

const DIR = 'docs/product/decisions';
const gitIn = (cwd: string) => (...args: string[]): string => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
type Git = ReturnType<typeof gitIn>;
const lines = (s: string): string[] => s.split('\n').filter(Boolean);
const day = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

const decisionFiles = (internal: string) => readdirSync(join(internal, DIR)).filter(f => /^(rules-.+|\d{4}-\d\d)\.md$/.test(f)).sort()
  .map(file => ({ file, text: readFileSync(join(internal, DIR, file), 'utf8') }));

/** Main's own steps (its merges, and commits made straight on it) after a commit or a time, oldest first, with the items each finishes. */
function stepsOnMain(atlas: Git, range: string[]): Array<Merged & { at: number }> {
  return lines(atlas('log', '--first-parent', '--reverse', '--format=%H%x09%ct%x09%P%x09%s', ...range)).map(l => {
    const [sha, time, parents, subject] = l.split('\t');
    const second = parents.split(' ')[1];
    const inside = second ? [`${sha}^1..${second}`] : ['-1', sha];
    const bodies = atlas('log', '--no-merges', '--format=%B%x00', ...inside).split('\0').map(b => b.trim()).filter(Boolean);
    const partOf = [...atlas('log', '--format=%B', ...inside).matchAll(/^Part of:\s*(.+)$/gim)].flatMap(m => m[1].match(/\bCIV-\d+\b/g) ?? []);
    const changed = lines(atlas('diff', '--name-only', `${sha}^1`, sha));
    return {
      items: itemsFinished(subject, lines(atlas('log', '--no-merges', '--format=%s', ...inside)), partOf), date: day(+time), sha: sha.slice(0, 10), at: +time, quiet: saysNothingVisible(bodies),
      storedData: changed.some(f => /^(pipeline|config\/agencies)\//.test(f) && !/(^|\/)__tests__\/|\.test\.ts$/.test(f)),
    };
  });
}

/** When each line was last written: only a merge after that can prove it wrong. */
function writtenAt(internal: Git, file: string): Map<number, number> {
  const out = new Map<number, number>();
  let line = 0;
  for (const l of internal('blame', '--line-porcelain', '--', `${DIR}/${file}`).split('\n')) {
    const head = /^\^?[0-9a-f]{39,40} \d+ (\d+)/.exec(l);
    if (head) line = +head[1];
    else if (l.startsWith('committer-time ')) out.set(line, +l.slice(15));
  }
  return out;
}

export function wrongStatusLines(atlasDir: string, internalDir: string, main: string, held: readonly string[] = []): string[] {
  const atlas = gitIn(atlasDir), internal = gitIn(internalDir);
  const files = decisionFiles(internalDir).map(f => ({ ...f, lines: statusLines(f.text) }));
  if (!files.some(f => f.lines.length)) return [`no Status: line found in ${DIR}: the check can't read them`];
  const out = [...files.flatMap(f => statusProblems(f.file, f.text)), ...disagreements(files)];
  // Lines a later merge can prove wrong: "not on main yet" and "nothing to build".
  const claims = (s: { state: string }) => s.state === 'open' || s.state === 'nothing';
  const open = files.filter(f => f.lines.some(claims)).flatMap(f => {
    const written = writtenAt(internal, f.file);
    return f.lines.filter(claims).map(s => ({ ...s, file: f.file, since: written.get(s.line) ?? 0 }));
  });
  const steps = open.length ? stepsOnMain(atlas, [`--since=${Math.min(...open.map(s => s.since))}`, main]) : [];
  for (const s of open) {
    const step = steps.find(m => m.at > s.since && m.items.includes(s.within ?? s.item.split(' ')[0]));
    if (step && s.state === 'open' && held.includes(s.within ?? s.item.split(' ')[0])) continue;
    if (step) out.push(`${s.file}:${s.line} says ${s.item} ${s.state === 'open' ? 'is not on main' : 'has nothing to build'}, but ${s.within ?? s.item.split(' ')[0]} merged on ${step.date} (${step.sha}). If only a part did, name in brackets what is left`);
  }
  // A merge is written here before the manager pushes main, so GitHub's main can lack it for a day.
  const yesterday = day(Date.now() / 1000 - 86400);
  for (const f of files) for (const s of f.lines) {
    if (s.state !== 'on main') continue;
    let time = '';
    try { atlas('merge-base', '--is-ancestor', s.sha!, main); time = atlas('log', '-1', '--format=%ct', s.sha!); } catch { /* not there */ }
    if (!time) { if (s.date! < yesterday) out.push(`${f.file}:${s.line} says ${s.item} is on main in ${s.sha}, and main doesn't have that commit`); }
    else if (day(+time) !== s.date) out.push(`${f.file}:${s.line} says ${s.date}, but ${s.sha} is from ${day(+time)}`);
  }
  return out;
}

/** Runs `work` in a folder of its own holding GitHub's main, since other chats edit the shared checkout. */
function inFreshCopy<T>(internalDir: string, work: (dir: string) => T): T {
  const internal = gitIn(internalDir);
  const dir = join(mkdtempSync(join(tmpdir(), 'rule-status-')), 'internal');
  try {
    internal('fetch', '-q', 'origin', 'main');
    internal('worktree', 'add', '-q', '--detach', dir, 'origin/main');
    return work(dir);
  } finally {
    rmSync(join(dir, '..'), { recursive: true, force: true });
    internal('worktree', 'prune');
  }
}

/** Writes the merged items' lines and pushes them to Atlas-Internal's main. Returns the lines now saying "on main", and those left open after a quiet merge. */
function writeMerged(dir: string, steps: readonly Merged[]): { n: number; quiet: string[] } {
  const here = gitIn(dir);
  for (let attempt = 1; ; attempt++) {
    let n = 0;
    const quiet: string[] = [];
    for (const { file, text } of decisionFiles(dir)) {
      const next = steps.reduce(markMerged, text);
      if (next === text) continue;
      const old = text.split('\n');
      next.split('\n').forEach((l, i) => {
        if (l === old[i]) return;
        const s = readStatus(l, i + 1)!;
        if (s.state === 'open') quiet.push(`${s.item} at ${file}:${s.line}`); else n++;
      });
      writeFileSync(join(dir, DIR, file), next);
    }
    if (!n && !quiet.length) return { n, quiet };
    here('commit', '-q', '-a', '-m', `Status lines after a merge into Atlas main: ${[...new Set(steps.flatMap(s => s.items))].join(', ')}`);
    try { here('push', '-q', 'origin', 'HEAD:main'); return { n, quiet }; } catch (error) {
      if (attempt === 3) throw error;
      // Another chat pushed first: start again from its version.
      here('fetch', '-q', 'origin', 'main');
      here('reset', '-q', '--hard', 'origin/main');
    }
  }
}

/** The lines still saying "not on main yet" for items that merged with something left open: the writer leaves them to a person. */
const heldLines = (dir: string, held: readonly string[]): string[] => decisionFiles(dir)
  .flatMap(f => statusLines(f.text).filter(s => s.state === 'open' && held.includes(s.within ?? s.item.split(' ')[0])).map(s => `${s.item} at ${f.file}:${s.line}`));

if (ranDirectly(import.meta.url)) {
  const [what, a, b] = process.argv.slice(2);
  const atlasDir = resolve(import.meta.dirname, '../..');
  const ids = (name: string) => (arg(name) ?? '').split(',').filter(Boolean);
  const open = ids('--open'), done = ids('--done');
  if (what === 'merged' && a && b) {
    const all = stepsOnMain(gitIn(process.cwd()), [`${a}..${b}`]);
    const steps = all.map(s => s.items.filter(i => !open.includes(i)).map(i => ({ ...s, items: [i], quiet: s.quiet && !done.includes(i) }))).flat();
    const { n, quiet, held } = inFreshCopy(atlasInternalDir(), dir => ({ ...writeMerged(dir, steps), held: heldLines(dir, all.flatMap(s => s.items.filter(i => open.includes(i)))) }));
    if (n) console.log(`Settled rules: ${n} Status line${n === 1 ? '' : 's'} now ${n === 1 ? 'says' : 'say'} "on main".`);
    if (quiet.length) console.log(`Settled rules: merged with nothing changed on screen, so still "not on main yet": ${quiet.join(', ')}. If the rule is whole, run "node scripts/ops/rule-status.ts merged ${a} ${b} --done <CIV-id>".`);
    if (held.length) console.log(`Settled rules: merged but still open, so not changed: ${held.join(', ')}. If the rule itself is on main, run "node scripts/ops/rule-status.ts merged ${a} ${b} --done <CIV-id>"; if not, name in brackets what is left.`);
    if (!n && !quiet.length && !held.length) console.log('Settled rules: no Status line waits for these items.');
  } else if (what === 'check') {
    const compare = (dir: string) => [...ruleScopeProblems(dir).problems, ...decidedByProblems(dir), ...wrongStatusLines(atlasDir, dir, arg('--main') ?? 'main', open)];
    const wrong = a && !a.startsWith('--') ? compare(resolve(a)) : inFreshCopy(atlasInternalDir(), compare);
    console.log(wrong.length ? `Settled rules' lines to correct (${wrong.length}):\n${wrong.map(w => `  - ${w}`).join('\n')}` : "Every settled rule's Status: line matches main, and its Scope: and Decided by: lines are right.");
    process.exitCode = wrong.length ? 1 : 0;
  } else {
    console.error('Usage: rule-status.ts check [<Atlas-Internal>] [--main <ref>] | merged <before> <after> [--open <ids>] [--done <ids>]');
    process.exitCode = 2;
  }
}
