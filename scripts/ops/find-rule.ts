/**
 * CIV-4412, CIV-7185: `npm run -s find-rule -- …` from any Atlas worktree.
 *
 *   "<words>" [--limit N]             up to 8 places where the rule, shared value or past answer lives, each as file:line
 *                                     (or issue / item ID) with its words and a settled rule's scope, then the Linear bugs.
 *   --filing "<the new bug's title>"  before filing: the closest earlier bugs in GitHub and Linear, fetched this minute.
 *   --cause "<file>:<function>"       before building a fix: every bug with that cause, fetched this minute, and whether
 *                                     yours is the third. "<group> · <file>:<function>" counts one group only; --for
 *                                     CIV-123 (or "#123") leaves out your own bug.
 *
 * The copies searched (~/.cache/atlas-find-rule) refresh first, within the run, when over 15 minutes old. Whatever
 * couldn't be read is said above the results. Each run is noted in usage.jsonl beside them (findRuleLog.ts).
 */
import { resolve } from 'node:path';
import { CAUSE_GROUPS, causeAnswer, parseCauseQuery } from './bugCause';
import { fetchCauseBugs, sortedBugs } from './bugCauseFetch';
import { filingLines, loadChunks, runLines } from './findRule';
import { refreshLinearBugs } from './findRuleBugs';
import { refreshGithubTitles } from './findRuleFresh';
import { refreshLinearAnswers } from './findRuleLinear';
import { logRun, type Run } from './findRuleLog';

const repo = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
/** Takes an option and its value out of the arguments. */
function option(name: string): string | null {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1] ?? '';
}
const limit = Math.max(1, Number(option('--limit')) || 8);
const self = option('--for');
const mode: Run['mode'] = args.includes('--cause') ? 'cause' : args.includes('--filing') ? 'filing' : 'search';
const words = args.filter(a => !a.startsWith('--')).join(' ').trim();
const usage = (): never => {
  console.log('Usage: npm run -s find-rule -- "<words>" [--limit N] | --filing "<the new bug\'s title>" | --cause "<file>:<function>" [--for CIV-123]');
  if (mode === 'cause') console.log(`A group may come first, as "own buses · rowTrips.ts:<function>". Groups: ${Object.keys(CAUSE_GROUPS).join(', ')}.`);
  process.exit(1);
};
if (!words) usage();

let answer: { lines: string[]; results: number };
let warnings: string[];
if (mode === 'cause') {
  const query = parseCauseQuery(words) ?? usage();
  const { bugs, failures } = await fetchCauseBugs();
  const { lines, found } = causeAnswer(bugs, query, { failures, self, sorted: sortedBugs() });
  answer = { lines, results: found };
  warnings = failures;
} else {
  const fresh = mode === 'filing' ? { maxAgeMs: -1 } : {};
  const [bugs, titles, answers] = await Promise.all([refreshLinearBugs(fresh), refreshGithubTitles(fresh), mode === 'filing' ? null : refreshLinearAnswers()]);
  warnings = [titles, answers, bugs].filter(w => w != null);
  const chunks = loadChunks(repo);
  if (mode === 'filing') answer = filingLines(chunks, words, warnings);
  else {
    answer = runLines(chunks, words, limit, bugs);
    answer.lines.unshift(...[titles, answers].filter(w => w != null));
  }
}
for (const line of answer.lines) console.log(line);
logRun({ mode, words, results: answer.results, failed: warnings.length > 0 }, { repo });
// Not checked is not "none": a script that calls this must be able to tell.
if (mode !== 'search' && warnings.length) process.exitCode = 2;
