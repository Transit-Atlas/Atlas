/**
 * CIV-6029: starts the check of a branch against what Ryan asked for. Reads the item and all its comments from Linear and
 * writes the reviewer's brief and an empty check record; merge-ready.sh won't merge a visible change until it is complete.
 *
 *   npm run ask-check -- CIV-123 [branch]            (branch: the one checked out here)
 *   npm run ask-check -- CIV-123 --merged            an item that is already on main
 *   npm run ask-check -- CIV-123 [branch] --replace  starts over, wiping a record that is already filled in; its outcomes are kept beside the new one (CIV-7734)
 *   npm run ask-check -- CIV-123 [branch] --diff     a second, short review of only what changed since the full one passed (CIV-7314)
 *   npm run ask-check -- CIV-123 [branch] --status   what the record still lacks (branch: the record's own)
 *   npm run ask-check -- --carry CIV-123 <branch>    moves the record to the branch's new commit, when its own lines didn't change; names any figure files that did (CIV-7905)
 *   npm run ask-check -- CIV-123 --reread            reads a saved record's quotes again, keeping every answer (CIV-7687)
 *
 * Start it when the branch is ready to be looked at, and give the reviewer the brief it names, as it is.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { briefOf, hasAnswers, MERGED, newRecord, outcomeOf, recordComment, recordProblems, rereadRecord, sourceText, stillOpen } from './askCheck';
import { branchChange, branchExists, carriedRecord, itemOfBranch, mergedChange, readRecord, recordFile, recordsDir, unseenFigures } from './askCheckGit';
import { earlierOutcomes, keepOutcomes } from './askCheckEarlier';
import { readItem, openStates } from './askCheckLinear';
import { aloneProblems, changeSince, checkProblems, firstProblems, newShort, readShort, shortBrief, shortComment, shortFile, shortFindings, shortHasAnswers } from './askCheckShort';

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const [item, given] = args;
if (!/^CIV-\d+$/.test(item ?? '')) { console.error('Usage: npm run ask-check -- CIV-123 [branch | --merged] [--status | --carry | --diff | --replace | --reread]'); process.exit(2); }
const status = process.argv.includes('--status');
const carry = process.argv.includes('--carry');
const saved = status || carry ? readRecord(item) : null;
const merged = process.argv.includes('--merged') || (!given && saved?.patch === MERGED);
// CIV-7709: with no branch named, a saved record says which one it is of. The one checked out here made a finished check read as an old one.
const branch = merged ? 'main' : given ?? (status ? saved?.branch : undefined) ?? execFileSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { encoding: 'utf8' }).trim();

if (process.argv.includes('--reread')) {
  const old = readRecord(item);
  if (!old) { console.log(`${item} has no check record: run npm run ask-check -- ${item}`); process.exit(1); }
  const again = rereadRecord(old), file = recordFile(item);
  writeFileSync(file, `${JSON.stringify(again, null, 2)}\n`);
  writeFileSync(file.replace(/\.json$/, '.md'), briefOf(again, file, (again.source.match(/!\[|<linear-image/g) ?? []).length));
  console.log(`${item}: ${again.quotes.length} to judge, ${again.notTaken!.filter(q => q.his === null).length} for the reviewer to decide, ${again.notTaken!.filter(q => q.his === false).length} not his. Answers kept.`);
  process.exit(0);
}

if (carry) {
  const moved = saved ? carriedRecord(saved, branch, new Date().toISOString()) : { refused: 'it has no check record' };
  if ('refused' in moved) { console.log(`${item} not carried: ${moved.refused}.`); process.exit(1); }
  writeFileSync(recordFile(item), `${JSON.stringify(moved.record, null, 2)}\n`);
  console.log(`${item}: carried from ${saved!.commit.slice(0, 7)} to ${moved.record.commit.slice(0, 7)}, not re-checked.`);
  const unseen = unseenFigures(moved.record, branch);
  if (unseen) console.log(`${item}: ${unseen}. Have those read before the merge.`);
  process.exit(0);
}

// CIV-7709: a finished item's branch is gone, and main has moved on, so its record is only set against itself.
const alone = status && saved && saved.patch !== MERGED && (merged || !branchExists(branch));
if (alone && given && !merged && given !== saved.branch) { console.log(`${item}: there is no branch ${given} here. Its check is of ${saved.branch}.`); process.exit(1); }

const change = alone ? { commit: saved.commit, patch: saved.patch, commits: [] } : merged ? { ...mergedChange(item), commits: [] } : branchChange(branch, item);

if (status) {
  const record = saved;
  if (!record) { console.log(`${item} has no check record: run npm run ask-check -- ${item}`); process.exit(1); }
  const isOpen = await openStates([record, readShort(item)].filter(r => !!r));
  const { problems, short } = alone ? aloneProblems(record, readShort(item), id => isOpen(id) === false || isOpen(id)) : merged ? { problems: recordProblems(record, change.patch, isOpen), short: null } : checkProblems(branch, item, itemOfBranch(branch), record, change, isOpen);
  // What a finished item left open may have been done since.
  const left = (r: Parameters<typeof stillOpen>[0]) => stillOpen({ differences: alone ? r.differences.filter(d => { const o = outcomeOf(d); return !o || !('open' in o) || isOpen(o.open) !== false; }) : r.differences });
  const open = [...left(record), ...(short ? left(short) : [])];
  if (alone) console.log(`${item}: its check is of ${saved.branch} at ${saved.commit.slice(0, 7)}. ${branchExists(saved.branch) ? 'This reads the record as it was saved' : "That branch isn't here any more"}, so whether anything changed after it can't be told.\n`);
  const verdict = open.length ? `the check is complete, still open: ${open.join('; ')}. Keep it In Progress.` : 'the check is complete.';
  console.log(problems.length ? `${item} isn't ready:\n${problems.map(p => `- ${p}`).join('\n')}${earlierOutcomes(item, [...record.differences, ...(short?.differences ?? [])])}` : `${item}: ${verdict}\n\n${recordComment(record)}${short ? `\n${shortComment(short)}` : ''}`);
  const unseen = alone || merged ? '' : unseenFigures(record, (itemOfBranch(branch) ?? item) === item ? branch : record.commit, short);
  if (unseen) console.log(`\n${item}: ${unseen}.`);
  process.exit(problems.length ? 1 : 0);
}

// CIV-7314: the first record is only read here; the second goes beside it.
if (process.argv.includes('--diff')) {
  const stop = (why: string): never => { console.error(`${item}: no short review. ${why}`); process.exit(1); };
  const first = readRecord(item);
  if (!first) stop('It has no full review to stand on.');
  const old = readShort(item);
  // `at` is when that full review started, so filling in an outcome on its record since doesn't make this second review an old one.
  const goesWithFirst = old && old.first.at === first!.at;
  if (goesWithFirst && old.fullReview.trim()) stop(`The reviewer asked for a full review: ${old.fullReview.trim()}. Start one with --replace, without --diff.`);
  if (goesWithFirst && (old.result === 'FAIL' || old.differences.length)) stop(`Its second review ${old.result === 'FAIL' ? 'failed' : 'found differences'}, and starting another would wipe what it found${shortFindings(old).map(w => `\n- ${w}`).join('')}\nStart a full review with --replace, without --diff.`);
  if (goesWithFirst && shortHasAnswers(old) && !process.argv.includes('--replace')) stop('Its second record already has answers in it, and starting again would wipe them. To do that, add --replace.');
  const problems = firstProblems(first!, await openStates([first!]));
  const since = problems.length ? null : changeSince(first!.commit, branch);
  if (!since) stop(`\n${problems.map(p => `- ${p}`).join('\n')}`);
  if (!since!.lines.length) stop(`Nothing that can show or change a figure changed since ${first!.commit.slice(0, 7)}.`);
  if (since!.refused.length) stop(`Only wording, a named list or a fix to something the first review found can have one, so this needs a full review (--replace, without --diff):\n${since!.refused.map(r => `- ${r}`).join('\n')}`);
  // The brief lists the full review's quotes. A script can't tell whose words a new comment holds, so any change to the item needs a full review.
  const now = await readItem(item).catch((error: unknown) => stop(`The item couldn't be read from Linear, so words Ryan added since can't be ruled out: ${error instanceof Error ? error.message.split('\n')[0] : error}`));
  if (sourceText(now) !== first!.source) stop('The item\'s text or comments changed since the full review read them, and may hold new words of Ryan\'s, so this needs a full review (--replace, without --diff).');
  const short = newShort(first!, { name: branch, commit: change.commit }, since!, new Date().toISOString());
  const file = shortFile(item), brief = file.replace(/\.json$/, '.md');
  writeFileSync(file, `${JSON.stringify(short, null, 2)}\n`);
  writeFileSync(brief, shortBrief(first!, short, file, recordFile(item)));
  console.log(`${item}: ${short.lines.length} changed lines since ${short.first.commit.slice(0, 7)}, reaching ${short.reaches.length} files.\nBrief for the reviewer: ${brief}\nRecord it fills in: ${file}\nThe item was read now, not again at the merge: if Ryan adds words before then, start a full review.`);
  process.exit(0);
}

// CIV-7310: a second start wiped a finished check, and a start on a branch with nothing on it gave the reviewer nothing to look at.
const before = readRecord(item);
if (before && hasAnswers(before) && !process.argv.includes('--replace')) {
  console.error(`${item} not started: its check record already has answers in it (${before.branch} at ${before.commit.slice(0, 7)}), and starting again would wipe them. To read it, add --status. If only main was merged in, use --carry. If only words, a named list or a fix changed since it passed, use --diff. To wipe it and start over, add --replace.`);
  process.exit(1);
}
if (!merged && !change.commits.length) {
  console.error(`${item} not started: ${branch} has no commits that main lacks, so there is nothing to check. Name the branch with the work, or add --merged if it is already on main.`);
  process.exit(1);
}

const source = await readItem(item);
const record = newRecord(source, { name: branch, commit: change.commit, patch: change.patch }, new Date().toISOString());
mkdirSync(recordsDir(), { recursive: true });
const file = recordFile(item), brief = file.replace(/\.json$/, '.md');
const kept = before ? keepOutcomes(item, before, readShort(item)) : 0;
writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
// CIV-7314: what a second review found is told to the next full one, or a pass here would let it be wiped unseen.
const found = shortFindings(readShort(item));
writeFileSync(brief, briefOf(record, file, (record.source.match(/!\[|<linear-image/g) ?? []).length)
  + (found.length ? `\n## Look at these again\n\nAn earlier short review found them. Write each one that is still there under "differences".\n\n${found.map(f => `- ${f}`).join('\n')}\n` : ''));
console.log(`${item}: ${record.quotes.length} quote${record.quotes.length === 1 ? '' : 's'} to check.\nBrief for the reviewer: ${brief}\nRecord it fills in: ${file}${kept ? `\n${kept} outcome${kept === 1 ? '' : 's'} kept from the old review: --status lists them once the new differences are in. None is applied.` : ''}`);
