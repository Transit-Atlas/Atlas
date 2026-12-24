/**
 * CIV-6029: starts the check of a branch against what Ryan asked for. Reads the item and all its comments from Linear and
 * writes the reviewer's brief and an empty check record; merge-ready.sh won't merge a visible change until it is complete.
 *
 *   npm run ask-check -- CIV-123 [branch]            (branch: the one checked out here)
 *   npm run ask-check -- CIV-123 --merged            an item that is already on main
 *   npm run ask-check -- CIV-123 [branch] --status   what the record still lacks
 *   npm run ask-check -- --carry CIV-123 <branch>    moves the record to the branch's new commit, when its own lines didn't change
 *
 * Start it when the branch is ready to be looked at, and give the reviewer the brief it names, as it is.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { briefOf, MERGED, newRecord, recordComment, recordProblems, stillOpen } from './askCheck';
import { branchChange, carriedRecord, itemOfBranch, mergedChange, patchThatCounts, readRecord, recordFile, recordsDir } from './askCheckGit';
import { readItem, openStates } from './askCheckLinear';

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const [item, given] = args;
if (!/^CIV-\d+$/.test(item ?? '')) { console.error('Usage: npm run ask-check -- CIV-123 [branch | --merged] [--status | --carry]'); process.exit(2); }
const status = process.argv.includes('--status');
const carry = process.argv.includes('--carry');
const saved = status || carry ? readRecord(item) : null;
const merged = process.argv.includes('--merged') || (!given && saved?.patch === MERGED);
const branch = merged ? 'main' : given ?? execFileSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { encoding: 'utf8' }).trim();

if (carry) {
  const moved = saved ? carriedRecord(saved, branch, new Date().toISOString()) : { refused: 'it has no check record' };
  if ('refused' in moved) { console.log(`${item} not carried: ${moved.refused}.`); process.exit(1); }
  writeFileSync(recordFile(item), `${JSON.stringify(moved.record, null, 2)}\n`);
  console.log(`${item}: carried from ${saved!.commit.slice(0, 7)} to ${moved.record.commit.slice(0, 7)}, not re-checked.`);
  process.exit(0);
}

const change = merged ? mergedChange(item) : branchChange(branch, item);

if (status) {
  const record = saved;
  if (!record) { console.log(`${item} has no check record: run npm run ask-check -- ${item}`); process.exit(1); }
  const problems = recordProblems(record, merged ? change.patch : patchThatCounts(branch, item, itemOfBranch(branch), record, change), await openStates([record]));
  const open = stillOpen(record);
  const verdict = open.length ? `the check is complete, still open: ${open.join('; ')}. Keep it In Progress.` : 'the check is complete.';
  console.log(problems.length ? `${item} isn't ready:\n${problems.map(p => `- ${p}`).join('\n')}` : `${item}: ${verdict}\n\n${recordComment(record)}`);
  process.exit(problems.length ? 1 : 0);
}

const source = await readItem(item);
const record = newRecord(source, { name: branch, commit: change.commit, patch: change.patch }, new Date().toISOString());
mkdirSync(recordsDir(), { recursive: true });
const file = recordFile(item), brief = file.replace(/\.json$/, '.md');
writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
writeFileSync(brief, briefOf(record, file, (record.source.match(/!\[|<linear-image/g) ?? []).length));
console.log(`${item}: ${record.quotes.length} quote${record.quotes.length === 1 ? '' : 's'} to check.\nBrief for the reviewer: ${brief}\nRecord it fills in: ${file}`);
