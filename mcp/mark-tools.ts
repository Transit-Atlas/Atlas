/**
 * CIV-8183: marks each tool result in a test round, in `<round>.tools.json` beside its chat. The runners call it after a round, which
 * marks what a result shows to be wrong by itself and leaves the rest not checked; whoever grades the answers fills in the rest.
 *
 *   npx tsx mcp/mark-tools.ts <round prefix>                                     what isn't marked yet, and the faults to file
 *   npx tsx mcp/mark-tools.ts <round prefix> 6=route_frequency                   where question 6's figure came from ("none", "can't tell")
 *   npx tsx mcp/mark-tools.ts <round prefix> "6.1=wrong:weekday hours for a Sunday" 6.2=right 6.1=CIV-8100 6.planned=routes_near
 */
import { writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readGrades, readRound } from './roundFiles';
import { TOOLS } from './toolDefs';
import { faultsToFile, markRound, setMark } from './toolMarks';

const [prefix, ...notes] = process.argv.slice(2);
if (!prefix || prefix.startsWith('--')) { console.error('usage: mark-tools.ts <round prefix> [<question>=<tool> | <question>.<result>=right|wrong:<why>|CIV-<n>] ...'); process.exit(2); }
const known = new Set<string>(TOOLS.map(t => t.name)), round = readRound(prefix, readGrades(dirname(prefix)));
const marks = markRound(round.answers, round.marks ?? {}, known, q => round.grade(q)?.planned ?? null);
try { for (const note of notes) setMark(marks, note, known); } catch (e) { console.error((e as Error).message); process.exit(2); }
writeFileSync(`${prefix}.tools.json`, `${JSON.stringify(marks, null, 1)}\n`);

const results = Object.values(marks).flatMap(m => m.results), count = (mark: string | null) => results.filter(r => r.mark === mark).length;
console.log(`${prefix}.tools.json: ${results.length} results, ${count('right')} right, ${count('wrong')} wrong, ${count(null)} not checked; ${Object.values(marks).filter(m => m.figureFrom === null).length} of ${Object.keys(marks).length} answers don't say which tool their figure came from`);
const faults = faultsToFile([{ round: round.name, marks, passed: q => round.grade(q)?.right ?? null }]);
if (faults.length) console.log(`\nFaults to file (then mark each with its item, "6.1=CIV-<n>"):\n- ${faults.join('\n- ')}`);
