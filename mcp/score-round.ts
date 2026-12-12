/**
 * CIV-4221: records whether each answer in a test round passed, in `<round>.scores.json` beside its chat, then rebuilds
 * the tally. The runners write the file with every question unscored (null); whoever checks the answers fills it in.
 * usage: npx tsx mcp/score-round.ts <round prefix, e.g. _reports/mcp-tests/2026-12-06-x-claude-locked> 1=pass 2=fail ...
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [prefix, ...marks] = process.argv.slice(2);
if (!prefix || !marks.length) { console.error('usage: score-round.ts <round prefix> <question>=pass|fail ...'); process.exit(2); }
const path = `${prefix}.scores.json`;
const scores: Record<string, string | null> = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
for (const m of marks) {
  const [q, v] = m.split('=');
  if (!q || (v !== 'pass' && v !== 'fail')) { console.error(`not a score: ${m} (use <question>=pass or =fail)`); process.exit(2); }
  if (existsSync(path) && !(q in scores)) { console.error(`no question ${q} in ${path}`); process.exit(2); }
  scores[q] = v;
}
writeFileSync(path, `${JSON.stringify(scores, null, 1)}\n`);
const open = Object.values(scores).filter(v => v === null).length;
console.log(`${path}: ${Object.values(scores).filter(v => v === 'pass').length} passed, ${Object.values(scores).filter(v => v === 'fail').length} failed, ${open} not scored`);
execFileSync('npx', ['tsx', resolve(import.meta.dirname, 'build-test-tally.ts')], { stdio: 'inherit' });
