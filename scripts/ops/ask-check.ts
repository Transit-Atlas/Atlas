/**
 * CIV-6029: starts the check of a branch against what Ryan asked for. Reads the item and all its comments from Linear and
 * writes the reviewer's brief and an empty check record; merge-ready.sh won't merge a visible change until it is complete.
 *
 *   npm run ask-check -- CIV-123 [branch]            (branch: the one checked out here)
 *   npm run ask-check -- CIV-123 [branch] --status   what the record still lacks
 *
 * Start it when the branch is ready to be looked at, and give the reviewer the brief it names, as it is.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { briefOf, newRecord, recordComment, recordProblems } from './askCheck';
import { branchChange, readRecord, recordFile, recordsDir } from './askCheckGit';
import { readItem, openStates } from './askCheckLinear';

const args = process.argv.slice(2).filter(a => a !== '--status');
const [item, given] = args;
if (!/^CIV-\d+$/.test(item ?? '')) { console.error('Usage: npm run ask-check -- CIV-123 [branch] [--status]'); process.exit(2); }
const branch = given ?? execFileSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const change = branchChange(branch, item);

if (process.argv.includes('--status')) {
  const record = readRecord(item);
  if (!record) { console.log(`${item} has no check record: run npm run ask-check -- ${item}`); process.exit(1); }
  const problems = recordProblems(record, change.patch, await openStates([record]));
  console.log(problems.length ? `${item} isn't ready:\n${problems.map(p => `- ${p}`).join('\n')}` : `${item}: the check is complete.\n\n${recordComment(record)}`);
  process.exit(problems.length ? 1 : 0);
}

const source = await readItem(item);
const record = newRecord(source, { name: branch, commit: change.commit, patch: change.patch }, new Date().toISOString());
mkdirSync(recordsDir(), { recursive: true });
const file = recordFile(item), brief = file.replace(/\.json$/, '.md');
writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
writeFileSync(brief, briefOf(record, file, (record.source.match(/!\[|<linear-image/g) ?? []).length));
console.log(`${item}: ${record.quotes.length} quote${record.quotes.length === 1 ? '' : 's'} to check.\nBrief for the reviewer: ${brief}\nRecord it fills in: ${file}`);
