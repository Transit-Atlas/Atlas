/**
 * CIV-4412: `npm run -s find-rule -- "<words>"` from any Atlas worktree. Prints up to 8 places where the rule, shared
 * value or past answer lives, each as file:line (or issue / item ID) and its words. `--limit N` for more. The GitHub
 * issue titles' copy and the copy of Ryan's answers in Linear comments (~/.cache/atlas-find-rule) refresh themselves in the
 * background when over a day old. The copy of the Linear bug titles (CIV-7185) refreshes first, within the run, when over
 * 15 minutes old; if that fails the run says so.
 */
import { resolve } from 'node:path';
import { loadChunks, refreshIssuesIfStale, runLines } from './findRule';
import { refreshLinearBugs } from './findRuleBugs';
import { refreshLinearIfStale } from './findRuleLinear';

const args = process.argv.slice(2);
const repo = resolve(import.meta.dirname, '../..');

const li = args.indexOf('--limit');
const limit = li >= 0 ? Math.max(1, Number(args[li + 1]) || 8) : 8;
const query = args.filter((a, i) => !a.startsWith('--') && (li < 0 || i !== li + 1)).join(' ').trim();
if (!query) { console.log('Usage: npm run -s find-rule -- "<words>" [--limit N]'); process.exit(1); }
refreshIssuesIfStale();
refreshLinearIfStale();
const bugsWarning = await refreshLinearBugs();

for (const line of runLines(loadChunks(repo), query, limit, bugsWarning)) console.log(line);
