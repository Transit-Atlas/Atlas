/**
 * CIV-8183: each tool's own result from the saved test rounds, against Ryan's rule (CIV-7364): ready, not ready, or not enough answers.
 * The answers alone can't make a tool ready: a fault that overstates service may be open in Linear and in no graded answer, so Strategy checks there first.
 *
 *   npx tsx mcp/score-tools.ts [--dir <reports dir>] [--on YYYY-MM-DD] [--json]
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assertKnownFlags, flagValue } from '../pipeline/cliFlags';
import { defaultReportsDir } from './build-test-tally';
import { readGrades, readRound } from './roundFiles';
import { TOOLS } from './toolDefs';
import { faultsToFile, markRound, scoreTools, type GradedAnswer, type RoundMarks } from './toolMarks';

const argv = process.argv.slice(2);
assertKnownFlags(argv, { '--dir': 'value', '--on': 'value', '--json': 'flag' });
const dir = flagValue('--dir') ?? defaultReportsDir(), today = flagValue('--on') ?? new Date().toISOString().slice(0, 10);
const names = TOOLS.map(t => t.name), known = new Set<string>(names), grades = readGrades(dir);
const answers: GradedAnswer[] = [], marked: Array<{ round: string; marks: RoundMarks; passed: (q: string) => boolean | null }> = [];
let cantTell = 0;
for (const f of readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}.*\.jsonl$/.test(f)).sort()) {
  const round = readRound(join(dir, f.slice(0, -'.jsonl'.length)), grades), marks = markRound(round.answers, round.marks ?? {}, known);
  marked.push({ round: round.name, marks, passed: q => round.grade(q)?.right ?? null });
  for (const a of round.answers) {
    const grade = round.grade(String(a.q)), m = marks[a.q], used = [...new Set(m.results.map(r => r.tool))];
    if (grade?.right == null) continue;
    // An answer that used one tool needs nobody to say which; with more than one, only the grader can, and nothing is guessed.
    const tool = m.figureFrom ?? (used.length === 1 ? used[0] : null);
    if (!tool || !known.has(tool)) { if (tool !== 'none') cantTell++; continue; }
    answers.push({ question: a.question, date: round.date, version: round.version, right: grade.right, tool, overstates: grade.overstates });
  }
}
const scores = scoreTools(answers, names, today).sort((a, b) => b.counted - a.counted), faults = faultsToFile(marked);
if (argv.includes('--json')) console.log(JSON.stringify({ on: today, scores, cantTell, faults }, null, 1));
else {
  console.log('| Tool | Answers that count | Right | Overstating, not put right | Result |\n|---|---|---|---|---|');
  for (const s of scores) console.log(`| ${s.tool} | ${s.counted} | ${s.counted ? `${s.right} (${(100 * s.right / s.counted).toFixed(1)}%)` : ''} | ${s.overstating.length || ''} | ${s.result} |`);
  console.log(`\n${cantTell} graded answers used more than one tool, or none, and nobody said which their figure came from, so they count for none.`);
  if (faults.length) console.log(`\nWrong results with no Linear item, ${faults.length} kinds:\n- ${faults.join('\n- ')}`);
}
