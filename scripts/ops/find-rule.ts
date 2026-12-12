/**
 * CIV-4412: `npm run -s find-rule -- "<words>"` from any Atlas worktree. Prints up to 8 places where the rule, shared
 * value or past answer lives, each as file:line (or issue / item ID) and its words. `--limit N` for more. The GitHub
 * issue titles' copy and the copy of Ryan's answers in Linear comments (~/.cache/atlas-find-rule) refresh themselves in the
 * background when over a day old.
 */
import { resolve } from 'node:path';
import { hitLine, loadChunks, refreshIssuesIfStale, search } from './findRule';
import { refreshLinearIfStale } from './findRuleLinear';

const args = process.argv.slice(2);
const repo = resolve(import.meta.dirname, '../..');

const li = args.indexOf('--limit');
const limit = li >= 0 ? Math.max(1, Number(args[li + 1]) || 8) : 8;
const query = args.filter((a, i) => !a.startsWith('--') && (li < 0 || i !== li + 1)).join(' ').trim();
if (!query) { console.log('Usage: npm run -s find-rule -- "<words>" [--limit N]'); process.exit(1); }
refreshIssuesIfStale();
refreshLinearIfStale();

const hits = search(loadChunks(repo), query, limit);
if (!hits.length) console.log(`Nothing found for "${query}". Try fewer or other words; if it isn't written down, ask (and log the answer).`);
for (const h of hits) console.log(hitLine(h));
