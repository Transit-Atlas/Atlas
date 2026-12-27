/**
 * CIV-3199: draws a test round from the question bank and writes it for the runners.
 * usage: npx tsx mcp/draw-round.ts <out prefix> <how many> --app "Claude Code" [--version 0.33.7] [--seed 1] [--ids F7,C14]
 *   <out prefix>-questions.txt  one question a line (mcp/run-round.py reads it)
 *   <out prefix>.ids.json       the bank IDs in the same order, so score "1" is the first ID (the tally reads it)
 * Run the round with the same out prefix, so its meta file (the Atlas Studio version) sits beside these.
 * --ids asks those questions as given (the Core 12, a retest); otherwise the draw skips questions already graded for the
 * app on that version, since a repeat on the same version does not count toward the bar.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { activeQuestions, readBank } from './questionBank';
import { drawRound } from './drawRound';
import { defaultReportsDir } from './build-test-tally';
import { readChats } from './testTally';
import { releaseOf, SERVER_VERSION } from './toolDefs';
import { hostedVersion } from './hostedVersion';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { app: { type: 'string' }, version: { type: 'string' }, seed: { type: 'string' }, ids: { type: 'string' }, reports: { type: 'string' } } });
const [prefix, howMany] = positionals;
if (!prefix || (!values.ids && (!howMany || !values.app))) {
  console.error('usage: draw-round.ts <out prefix> <how many> --app "<app>" [--version x] [--seed n] [--ids F7,C14]');
  process.exit(2);
}
const bank = readBank();
const byId = new Map(bank.map(q => [q.id, q]));
let ids: string[];
if (values.ids) {
  ids = values.ids.split(',').map(s => s.trim()).filter(Boolean);
  const bad = ids.filter(id => !byId.has(id) || byId.get(id)!.retired);
  if (bad.length) { console.error(`not active bank questions: ${bad.join(', ')}`); process.exit(2); }
} else {
  const version = values.version ?? (await hostedVersion())?.version ?? SERVER_VERSION;
  const { chats } = readChats(values.reports ?? defaultReportsDir());
  const mine = chats.filter(c => c.app === values.app);
  const timesAsked = new Map<string, number>();
  for (const c of mine) for (const id of c.asked) timesAsked.set(id, (timesAsked.get(id) ?? 0) + 1);
  const gradedThisVersion = new Set(mine.flatMap(c => c.graded.filter(g => releaseOf(g.version) === releaseOf(version)).map(g => g.id)));
  ids = drawRound(activeQuestions(bank), { n: Number(howMany), gradedThisVersion, timesAsked, seed: Number(values.seed ?? Date.now() % 2 ** 31) });
  console.log(`${values.app} on ${version}: ${gradedThisVersion.size} already graded on this version, ${activeQuestions(bank).length} active in the bank`);
}
writeFileSync(`${prefix}-questions.txt`, `${ids.map(id => byId.get(id)!.question).join('\n')}\n`);
writeFileSync(`${prefix}.ids.json`, `${JSON.stringify(ids)}\n`);
console.log(`${ids.length} questions: ${ids.join(' ')}`);
