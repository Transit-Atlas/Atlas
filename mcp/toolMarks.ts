/**
 * CIV-8183: a mark for each tool result an answer used, apart from the answer's own pass or fail. An app can work around a wrong
 * result by asking another tool, so its answer passes and the fault leaves no trace: routes_near gave weekday hours for a Sunday at
 * SEPTA, and the answer still had Sunday's.
 *
 * `<round>.tools.json` sits beside a round's chat: for each question, the tool the answer's figure came from and a mark for each
 * result, in the order the tools were called. Null is "not checked". What the saved result shows to be wrong by itself is marked here;
 * everything else is the grader's.
 */
import { MCP_TOOL_BAR } from '../shared/mcpTestTally';
import { DAY_TYPES } from '../shared/rules/days';

export type Mark = 'right' | 'wrong' | null;
/** "none": the app answered without a result. "can't tell": the grader looked and can't say. Null: nobody has looked. */
export type FigureFrom = string | 'none' | "can't tell" | null;
export interface ToolMark { tool: string; mark: Mark; /** Marked by the check below, or by whoever graded. */ by?: 'check' | 'grader'; why?: string; /** The fault's Linear item. */ item?: string }
/** `planned`: the tool the question was written for. It never gets the credit by itself: an app may answer from another. */
export interface QuestionMarks { planned: string | null; figureFrom: FigureFrom; results: ToolMark[] }
export type RoundMarks = Record<string, QuestionMarks>;

/** One saved tool call, as run-round.py logs it. */
export interface SavedCall { name: string; input?: Record<string, unknown>; return?: string }
export interface SavedAnswer { q: number; question: string; tools?: SavedCall[] }

const OURS = /^mcp__atlas-studio[^_]*__|^atlas-studio[.:/]/;
/** Atlas Studio's own tool, without the prefix each app gives it; null for an app's own tools. */
export const studioTool = (name: string, known: ReadonlySet<string>): string | null => {
  const bare = name.replace(OURS, '').split('__').at(-1)!;
  return known.has(bare) ? bare : null;
};

/** What a saved result shows to be wrong with no timetable: it gives another day's service for the day asked, and never names that day. */
export function wrongByItself(call: SavedCall): string | null {
  const text = call.return ?? '', asked = DAY_TYPES.find(d => d === call.input?.day);
  if (!asked || asked === 'Weekday' || !text.startsWith('{')) return null;
  // A day's own figures, not its name in a sentence: "weekdayService":{…}, or "day":"Weekday".
  const other = DAY_TYPES.find(d => d !== asked && new RegExp(`"${d}\\w*":\\s*[{[]|"day":\\s*"${d}"`, 'i').test(text));
  return other && !new RegExp(asked, 'i').test(text) ? `asked for ${asked}, and the result gives ${other} service without saying so` : null;
}

/** A round's marks: what was there already, each new result not checked, and the wrong ones a result shows by itself. A grader's mark is never changed. */
export function markRound(answers: readonly SavedAnswer[], before: RoundMarks, known: ReadonlySet<string>, planned: (q: string) => string | null = () => null): RoundMarks {
  return Object.fromEntries(answers.map(a => {
    const old = before[a.q], calls = (a.tools ?? []).flatMap(c => { const tool = studioTool(c.name, known); return tool ? [{ tool, call: c }] : []; });
    const results = calls.map(({ tool, call }, i): ToolMark => {
      const kept = old?.results[i];
      if (kept && kept.tool !== tool) throw new Error(`question ${a.q}: result ${i + 1} was ${kept.tool} and is now ${tool}; the round was asked again, so its marks don't fit it`);
      if (kept?.by === 'grader') return kept;
      const why = wrongByItself(call);
      return why ? { tool, mark: 'wrong', by: 'check', why, ...(kept?.item ? { item: kept.item } : {}) } : { tool, mark: null };
    });
    return [a.q, { planned: old?.planned ?? planned(String(a.q)), figureFrom: old?.figureFrom ?? null, results }];
  }));
}

/**
 * One grader's note put in the marks: "6=route_frequency" (where the answer's figure came from), "6.1=wrong:why it is wrong",
 * "6.2=right", "6.1=CIV-8100" (the fault's item), "6.planned=routes_near" (the tool the question was written for).
 */
export function setMark(marks: RoundMarks, note: string, known: ReadonlySet<string>): void {
  const m = /^(\d+)(?:\.(\d+|planned))?=(.+)$/s.exec(note), q = m && marks[m[1]];
  if (!m || !q) throw new Error(`not a mark, or no such question: ${note}`);
  if (m[2] === 'planned') {
    if (!known.has(m[3])) throw new Error(`no tool is called ${m[3]}`);
    q.planned = m[3];
    return;
  }
  if (!m[2]) {
    if (m[3] !== 'none' && m[3] !== "can't tell" && !q.results.some(r => r.tool === m[3])) throw new Error(`question ${m[1]} didn't use ${known.has(m[3]) ? m[3] : `a tool called ${m[3]}`}`);
    q.figureFrom = m[3];
    return;
  }
  const r = q.results[Number(m[2]) - 1];
  if (!r) throw new Error(`question ${m[1]} has ${q.results.length} results, so no ${m[2]}`);
  if (/^CIV-\d+$/.test(m[3])) { r.item = m[3]; return; }
  const [mark, ...why] = m[3].split(':');
  if (mark !== 'right' && mark !== 'wrong') throw new Error(`not a mark: ${note} (right, wrong:<why> or CIV-<n>)`);
  if (mark === 'wrong' && !why.join(':').trim()) throw new Error(`say why: ${note}`);
  r.mark = mark; r.by = 'grader';
  if (why.length) r.why = why.join(':').trim(); else delete r.why;
  if (mark === 'right') delete r.item;
}

/** Wrong results with no Linear item yet, one line for each tool and reason: each is a fault to file, a right answer's as much as a wrong one's. */
export function faultsToFile(rounds: ReadonlyArray<{ round: string; marks: RoundMarks; passed: (q: string) => boolean | null }>): string[] {
  const found = new Map<string, string[]>();
  for (const { round, marks, passed } of rounds) for (const [q, { results }] of Object.entries(marks)) results.forEach((r, i) => {
    if (r.mark !== 'wrong' || r.item) return;
    const key = `${r.tool}: ${r.why}`, at = `${round} ${q}.${i + 1}${passed(q) ? ' (the answer was right)' : ''}`;
    found.set(key, [...(found.get(key) ?? []), at]);
  });
  return [...found].map(([what, at]) => `${what}\n    ${at.join('\n    ')}`);
}

/** One graded answer, whichever app gave it. */
export interface GradedAnswer { question: string; date: string; version: string; right: boolean; /** Null where it can't be told. */ tool: string | null; overstates: boolean }
export interface ToolScore { tool: string; counted: number; right: number; /** Wrong answers not yet put right that say there's more service than there is. */ overstating: string[]; result: 'ready, if Linear has no open fault that overstates it' | 'not ready' | 'not enough answers' }

/**
 * Each tool against Ryan's rule (CIV-7364): "A tool is offered to the public once it has at least 30 checked answers from the last three
 * months, at least 9 in 10 of them right, and no unfixed fault that overstates service." How answers count is Strategy's ruling there:
 * different questions only, a repeat again only on a new version; wrong if any app got it wrong; the newer version's answer replaces a
 * wrong one; and the credit goes to the tool the figure came from.
 */
export function scoreTools(answers: readonly GradedAnswer[], tools: readonly string[], today: string): ToolScore[] {
  const from = new Date(`${today}T12:00:00Z`);
  from.setUTCMonth(from.getUTCMonth() - MCP_TOOL_BAR.months);
  const since = from.toISOString().slice(0, 10), asked = new Map<string, Map<string, GradedAnswer>>();
  for (const a of answers) {
    if (a.date < since || a.date > today || !a.tool) continue;
    const key = a.question.trim().toLowerCase(), versions = asked.get(key) ?? asked.set(key, new Map()).get(key)!, had = versions.get(a.version);
    if (!had || had.right) versions.set(a.version, a.right && had ? had : a);
  }
  const counted = [...asked.values()].flatMap(versions => {
    const list = [...versions.values()].sort((a, b) => a.date.localeCompare(b.date));
    return list.filter((a, i) => a.right || i === list.length - 1);
  });
  return tools.map(tool => {
    const mine = counted.filter(a => a.tool === tool), right = mine.filter(a => a.right).length, overstating = mine.filter(a => !a.right && a.overstates).map(a => a.question);
    const meets = right >= mine.length * MCP_TOOL_BAR.rightShare && !overstating.length;
    return { tool, counted: mine.length, right, overstating, result: mine.length < MCP_TOOL_BAR.questions ? 'not enough answers' : meets ? 'ready, if Linear has no open fault that overstates it' : 'not ready' };
  });
}
