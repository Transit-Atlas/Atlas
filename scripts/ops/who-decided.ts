/**
 * CIV-7759, CIV-8097: what Strategy (or Ryan, or a chat) decided over a given time: the lasting rules in the decision log and the one-off
 * decisions on Linear items.
 *
 *   npm run -s who-decided -- Strategy                                  the last 7 days
 *   npm run -s who-decided -- Costs --from 2026-12-20 [--to 2026-12-26]
 *   npm run -s who-decided -- --count [--from ...] [--to ...]           how many each decided, and what nobody is named for
 *   --log                                                               the decision log only, without reading Linear
 *
 * The list ends with how many log entries in that time don't say who made them, so a short list never reads as the whole one. Exits 1
 * when Linear couldn't be read, after printing what the log has.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atlasInternalPath } from '../lib/atlasInternal';
import { decidedBy, decisionsIn, NOT_RECORDED } from './decidedBy';
import { reason } from './findRuleFresh';
import { commentsSince, linearDecisions, weekCount } from './linearDecisions';

const args = process.argv.slice(2);
const after = (flag: string) => { const i = args.indexOf(flag); return i < 0 ? undefined : args[i + 1] ?? ''; };
const count = args[0] === '--count', who = args[0];
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const from = after('--from') ?? day(7), to = after('--to') ?? day(0);
if (!who || (who.startsWith('--') && !count) || ![from, to].every(d => /^\d{4}-\d\d-\d\d$/.test(d))) {
  console.error('Usage: npm run -s who-decided -- Strategy|--count [--from 2026-12-20] [--to 2026-12-26] [--log]');
  process.exit(2);
}
const dir = atlasInternalPath('docs/product/decisions');
const all = readdirSync(dir).filter(f => /^\d{4}-\d\d\.md$/.test(f)).flatMap(f => decisionsIn(readFileSync(join(dir, f), 'utf8')).map(d => ({ ...d, file: f })));
const comments = args.includes('--log') ? null : await commentsSince(from, !count).catch((e: unknown) => {
  console.log(`WARNING: Linear was NOT searched (${reason(e)}). ${count ? 'Nothing is counted.' : 'Only the decision log is below.'}`);
  process.exitCode = 1;
  return null;
});
if (count) {
  if (!comments) process.exitCode = 1;
  else console.log(weekCount(all, comments, from, to).join('\n'));
} else {
  const found = decidedBy(all, who, from, to);
  console.log(`${who} decided ${found.length} from ${from} to ${to} in the decision log:`);
  for (const d of found) console.log(`- ${d.date}  ${d.title}\n  ${d.said}  [${d.file}:${d.line}]`);
  if (comments) {
    const linear = decidedBy(linearDecisions(comments), who, from, to);
    console.log(`And ${linear.length} on Linear items:`);
    for (const d of linear) console.log(`- ${d.date}  ${d.id} ${d.title}\n  ${d.said}`);
  }
  const unsaid = all.filter(d => d.date >= from && d.date <= to && (!d.by || d.by === NOT_RECORDED));
  if (unsaid.length) console.log(`Not recorded who decided ${unsaid.length} more in that time:\n${unsaid.map(d => `- ${d.date}  ${d.title}  [${d.file}:${d.line}]`).join('\n')}`);
}
