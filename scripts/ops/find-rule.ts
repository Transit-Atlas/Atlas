/**
 * CIV-4412: `npm run -s find-rule -- "<words>"` from any Atlas worktree. Prints up to 8 places where the rule, shared
 * value or past answer lives, each as file:line (or issue / item ID) and its words. `--limit N` for more. The copies of the
 * GitHub issue titles, the Linear bug titles and Ryan's Linear answers (~/.cache/atlas-find-rule) refresh first, within the
 * run, when over 15 minutes old; if one fails the run says so (CIV-7185).
 */
import { resolve } from 'node:path';
import { loadChunks, runLines } from './findRule';
import { refreshLinearBugs } from './findRuleBugs';
import { refreshGithubTitles } from './findRuleFresh';
import { refreshLinearAnswers } from './findRuleLinear';

const args = process.argv.slice(2);
const repo = resolve(import.meta.dirname, '../..');

const li = args.indexOf('--limit');
const limit = li >= 0 ? Math.max(1, Number(args[li + 1]) || 8) : 8;
const query = args.filter((a, i) => !a.startsWith('--') && (li < 0 || i !== li + 1)).join(' ').trim();
if (!query) { console.log('Usage: npm run -s find-rule -- "<words>" [--limit N]'); process.exit(1); }

const [bugsWarning, ...others] = await Promise.all([refreshLinearBugs(), refreshGithubTitles(), refreshLinearAnswers()]);
for (const w of others) if (w) console.log(w);
for (const line of runLines(loadChunks(repo), query, limit, bugsWarning)) console.log(line);
