/**
 * CIV-7759: what Strategy (or Ryan) decided over a given time, from the decision log.
 *
 *   npm run -s who-decided -- Strategy                                  the last 7 days
 *   npm run -s who-decided -- Strategy --from 2026-12-20 [--to 2026-12-26]
 *
 * It ends with how many decisions in that time don't say who made them, so a short list never reads as the whole one.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atlasInternalPath } from '../lib/atlasInternal';
import { decidedBy, decisionsIn, NOT_RECORDED } from './decidedBy';

const args = process.argv.slice(2);
const after = (flag: string) => { const i = args.indexOf(flag); return i < 0 ? undefined : args[i + 1] ?? ''; };
const who = args[0];
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const from = after('--from') ?? day(7), to = after('--to') ?? day(0);
if (!who || who.startsWith('--') || ![from, to].every(d => /^\d{4}-\d\d-\d\d$/.test(d))) {
  console.error('Usage: npm run -s who-decided -- Strategy [--from 2026-12-20] [--to 2026-12-26]');
  process.exit(2);
}
const dir = atlasInternalPath('docs/product/decisions');
const all = readdirSync(dir).filter(f => /^\d{4}-\d\d\.md$/.test(f)).flatMap(f => decisionsIn(readFileSync(join(dir, f), 'utf8')).map(d => ({ ...d, file: f })));
const found = decidedBy(all, who, from, to) as typeof all;
console.log(`${who} decided ${found.length} from ${from} to ${to}:`);
for (const d of found) console.log(`- ${d.date}  ${d.title}\n  ${d.said}  [${d.file}:${d.line}]`);
const unsaid = all.filter(d => d.date >= from && d.date <= to && (!d.by || d.by === NOT_RECORDED));
if (unsaid.length) console.log(`Not recorded who decided ${unsaid.length} more in that time:\n${unsaid.map(d => `- ${d.date}  ${d.title}  [${d.file}:${d.line}]`).join('\n')}`);
