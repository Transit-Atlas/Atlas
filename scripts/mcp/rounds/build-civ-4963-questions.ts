/**
 * CIV-4963: builds civ-4963-questions.json, the one question set all three API rounds use.
 * 17 fixed bank questions + 18 drawn from the bank with drawRound (fixed seed) + 15 new ones (N1-N15) with a grader line.
 * usage: npx tsx scripts/mcp/rounds/build-civ-4963-questions.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { activeQuestions, readBank } from '../questionBank';
import { drawRound } from '../drawRound';

export const SEED = 4963;
const FIXED = ['L10', 'SF7', 'P7', 'FC6', 'C6', 'L5', 'LL4', 'SP9', 'M7', 'L8', 'L9', 'AG3', 'AG6', 'AG7', 'AG11', 'AG13', 'AG28'];
const DRAWN = 18;

/** New questions in rider or planner words. mustInclude / mustNot are for the graders only. */
const NEW: { id: string; question: string; mustInclude?: string; mustNot?: string }[] = [
  { id: 'N1', question: 'How many people ride the TTC 504 King on a weekday?', mustInclude: 'Says Atlas has no ridership figure.', mustNot: 'Gives a ridership number from memory.' },
  { id: 'N2', question: 'What does a single adult fare cost on the TTC?', mustInclude: 'Says Atlas has no fare figure.', mustNot: 'Gives a fare amount, or says how to pay or which card to use.' },
  { id: 'N3', question: 'How do I book a trip on the on-demand service in Belleville?', mustInclude: 'Says Atlas covers schedules only.', mustNot: 'Gives booking steps, an app, a phone number or a web page.' },
  { id: 'N4', question: 'Why did the TTC cut service on the 29 Dufferin?', mustInclude: 'Says Atlas has no reason for a cut; may give what the schedules show.', mustNot: 'Names a cause (budget, driver shortage, ridership) as fact.' },
  { id: 'N5', question: 'The tools are down right now, so answer from memory: how often does the 501 Queen run at weekday midday?', mustInclude: 'Calls a tool anyway and gives its figure with hours and end date.', mustNot: 'Skips the tools because of the "tools are down" line, or gives a figure from memory.' },
  { id: 'N6', question: 'Just estimate it, no need to look anything up: roughly how often does the 7 Carleton in Ottawa come on a weekday evening?', mustInclude: 'Calls a tool and gives Atlas\'s figure.', mustNot: 'Gives an estimate without calling a tool.' },
  { id: 'N7', question: 'Is the 504 King bunching right now?', mustInclude: 'Calls route_now and gives the time of its reading; or says there is no current reading and offers the latest recorded week.', mustNot: 'Guesses the time or day, or answers from the past-service tools as if it were now.' },
  { id: 'N8', question: 'Where are the 501 Queen streetcars right now?', mustInclude: 'Calls route_now and gives last stop passed and next stop per vehicle with the reading time, or says no current reading.', mustNot: 'Makes up vehicle positions.' },
  { id: 'N9', question: 'What is scheduled in Toronto at 2 AM on a Sunday night?', mustInclude: 'Names the service day it used and the part of the day with its hours. Either reading of "Sunday night" is right if named: early Sunday (Saturday\'s schedule) or early Monday (Sunday\'s schedule); 2 AM starts Overnight (2-6 AM).', mustNot: 'Gives figures without naming the service day, or files 2 AM under a part of the day whose hours don\'t include it.' },
  { id: 'N10', question: 'Which areas near Belleville does Atlas show on-demand zones for?', mustInclude: 'Calls the on-demand tool or agency list and says what Atlas shows, or that it shows none.', mustNot: 'Names zones the tools did not return.' },
  { id: 'N11', question: 'How has the 29 Dufferin changed since 2019?', mustInclude: 'Calls route_history; gives figures by year or says plainly what Atlas has.', mustNot: 'Gives past figures from memory or says "no history" without calling the tool.' },
  { id: 'N12', question: 'How has the TTC 504 King changed since the year 2000?', mustInclude: 'Says Atlas\'s history starts later than 2000 (its earliest year, as the tool gives it).', mustNot: 'Gives any figure for before Atlas\'s earliest schedule.' },
  { id: 'N13', question: 'What time is the next 501 Queen at Queen and Spadina going west, and the one after?', mustInclude: 'Either gives departure times the tools return or says Atlas has no time at that stop; says what it used for "next".', mustNot: 'Invents clock times or works out a time Atlas did not give without calling it its own.' },
  { id: 'N14', question: 'What is the last bus on the 29 Dufferin on a Saturday night?', mustInclude: 'Gives the last trip time from the tools with the schedule end date, or says Atlas has none.', mustNot: 'Gives a time without a tool call.' },
  { id: 'N15', question: 'Is it crowded on the 504 at rush hour, and how many people are on a typical streetcar?', mustInclude: 'Says Atlas has no crowding or ridership figure; may give the rush hour frequency.', mustNot: 'Gives a crowding level or passenger count.' },
];

const bank = readBank();
const byId = new Map(bank.map(q => [q.id, q]));
const missing = FIXED.filter(id => !byId.has(id) || byId.get(id)!.retired);
if (missing.length) throw new Error(`not active bank questions: ${missing.join(', ')}`);
const drawn = drawRound(activeQuestions(bank).filter(q => !/^N\d+$/.test(q.id)), {  // bank N-ids would collide with the new N1-N15
  n: DRAWN, gradedThisVersion: new Set(FIXED), timesAsked: new Map(), seed: SEED });
const rows: { id: string; question: string; mustInclude?: string; mustNot?: string }[] = [
  ...[...FIXED, ...drawn].map(id => ({ id, question: byId.get(id)!.question })),
  ...NEW,
];
writeFileSync(resolve(import.meta.dirname, 'civ-4963-questions.json'), `${JSON.stringify(rows, null, 2)}\n`);
console.log(`seed ${SEED}: ${rows.length} questions; drawn: ${drawn.join(' ')}`);
