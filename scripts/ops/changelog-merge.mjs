#!/usr/bin/env node
// CIV-6419: git's merge driver for CHANGELOG.md (.gitattributes: CHANGELOG.md merge=atlas-changelog).
//
//   node scripts/ops/changelog-merge.mjs <base> <ours> <theirs>     (git passes %O %A %B; the result is written to <ours>)
//
// The union driver it replaces kept every line either side had, so a branch made before the [Unreleased] list was sorted
// brought the whole old flat list back when it merged (Dec 19-20: 342 sorted entries grew back to 1,049). This driver
// merges the [Unreleased] section as a list instead:
//   - it keeps one side's list and order: ours, unless only theirs reordered the base's entries (a sort made on a branch);
//   - it drops what the other side deleted from the base, and adds what the other side added (new entries go at the top,
//     where a new entry is written; an entry the other side reworded replaces the old wording in place);
// so main's list plus the branch's own new entries come out, nothing else. The rest of the file (released versions, the
// title) merges as git normally merges text, and a real clash there is left as a conflict. No dependencies, so it runs
// in every worktree and on the cloud merge runner (merge-batch-lib.sh sets the driver up).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HEAD = '## [Unreleased]';

/** Splits a changelog into the text before [Unreleased], its entry lines (headings included, blanks left out), and the rest. */
export function splitChangelog(text) {
  const start = text.indexOf(`${HEAD}\n`);
  if (start < 0) {
    const firstRelease = text.search(/^## \[/m);
    const at = firstRelease < 0 ? text.length : firstRelease;
    return { before: text.slice(0, at), lines: [], after: text.slice(at), had: false };
  }
  const bodyStart = start + HEAD.length + 1;
  const next = text.slice(bodyStart).search(/^## \[/m);
  const end = next < 0 ? text.length : bodyStart + next;
  const lines = text.slice(bodyStart, end).split('\n').filter(line => line.trim());
  return { before: text.slice(0, start), lines, after: text.slice(end), had: true };
}

/** An entry's lead, the words in bold, without links or examples in brackets: two wordings of one entry share it. */
export const leadOf = line => {
  const bold = line.match(/^-+ *\*\*(.+?)\*\*/);
  if (!bold) return null;
  return bold[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s*\([^)]*\)/g, '').replace(/[\s.]+$/, '').toLowerCase();
};

const reordered = (side, base) => {
  const inSide = new Set(side);
  const inBase = new Set(base);
  const a = side.filter(line => inBase.has(line));
  const b = base.filter(line => inSide.has(line));
  return a.some((line, i) => line !== b[i]);
};

/** Merges three [Unreleased] entry lists (base, ours, theirs) into one. */
export function mergeEntries(base, ours, theirs) {
  const [keep, other] = reordered(theirs, base) && !reordered(ours, base) ? [theirs, ours] : [ours, theirs];
  const inBase = new Set(base);
  const inOther = new Set(other);
  const inKeep = new Set(keep);
  const droppedByOther = base.filter(line => !inOther.has(line));
  const gone = new Set(droppedByOther);
  // A reworded entry: the other side dropped the base's wording and added a new one with the same lead.
  const rewordOf = new Map();
  for (const line of droppedByOther) {
    const lead = leadOf(line);
    if (lead) rewordOf.set(lead, line);
  }
  const replace = new Map();
  const added = [];
  for (const line of other) {
    if (inBase.has(line) || inKeep.has(line)) continue;
    const old = rewordOf.get(leadOf(line) ?? '');
    if (old && inKeep.has(old) && !replace.has(old)) replace.set(old, line);
    else added.push(line);
  }
  const out = [];
  for (const line of keep) {
    if (replace.has(line)) out.push(replace.get(line));
    else if (!gone.has(line)) out.push(line);
  }
  // New entries go at the top, where a new entry is written: after the kept side's own new entries, above the first
  // entry both sides had and above the first topic heading.
  const seen = new Set(out);
  const fresh = [...new Set(added)].filter(line => !seen.has(line) && !line.startsWith('### '));
  const newHeadings = [...new Set(added)].filter(line => !seen.has(line) && line.startsWith('### '));
  const firstOld = out.findIndex(line => line.startsWith('### ') || inBase.has(line));
  const at = firstOld < 0 ? out.length : firstOld;
  return [...out.slice(0, at), ...fresh, ...out.slice(at), ...newHeadings];
}

/** Writes an entry list back as a section, as the file lays it out: a blank line around each heading and at the end. */
export function renderSection(lines) {
  if (lines.length === 0) return '';
  const out = [HEAD];
  for (const line of lines) {
    if (line.startsWith('### ')) out.push('', line, '');
    else out.push(line);
  }
  return `${out.join('\n')}\n\n`;
}

/** git merge-file on three texts; returns { text, clean }. */
function mergeText(base, ours, theirs) {
  const dir = mkdtempSync(join(tmpdir(), 'changelog-merge-'));
  try {
    const [o, a, b] = ['base', 'ours', 'theirs'].map((name, i) => {
      const path = join(dir, name);
      writeFileSync(path, [base, ours, theirs][i]);
      return path;
    });
    try {
      return { text: execFileSync('git', ['merge-file', '-p', a, o, b], { encoding: 'utf8' }), clean: true };
    } catch (err) {
      if (typeof err.status === 'number' && err.status > 0 && typeof err.stdout === 'string') return { text: err.stdout, clean: false };
      throw err;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The whole file: [Unreleased] merged as a list, the rest as text. */
export function mergeChangelog(base, ours, theirs) {
  const [o, a, b] = [base, ours, theirs].map(splitChangelog);
  const top = mergeText(o.before, a.before, b.before);
  const rest = mergeText(o.after, a.after, b.after);
  const entries = mergeEntries(o.lines, a.lines, b.lines);
  return { text: top.text + renderSection(entries) + rest.text, clean: top.clean && rest.clean };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [basePath, oursPath, theirsPath] = process.argv.slice(2);
  if (!basePath || !oursPath || !theirsPath) {
    console.error('usage: changelog-merge.mjs <base> <ours> <theirs>');
    process.exit(2);
  }
  const read = path => readFileSync(path, 'utf8');
  const { text, clean } = mergeChangelog(read(basePath), read(oursPath), read(theirsPath));
  writeFileSync(oursPath, text);
  process.exit(clean ? 0 : 1);
}
