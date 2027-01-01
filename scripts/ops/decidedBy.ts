/**
 * CIV-7759 (Ryan, December 28, 2026: "we need to keep track of who makes what decisions right"): who made each decision in Atlas-Internal's
 * log (docs/product/decisions/<month>.md). Every entry from DECIDED_FROM on holds one line, which can go on after a full stop or a bracket:
 *
 *   - Decided by: Ryan
 *   - Decided by: Strategy, under CIV-1
 *   - Decided by: the manager, under CIV-1      (a way of building, never what a card or the map says)
 *   - Decided by: the Costs chat, under CIV-1   (only a chat in DECIDING_CHATS, CIV-8097)
 *
 * An older December entry can name anyone, or say "not recorded". Pure, and read by plain node.
 */
export const DECIDED_FROM = '2026-12-28';
/** The chats a rule of Ryan's lets decide something themselves, with that rule. Any other chat's name is refused: it asks Strategy or Ryan. */
export const DECIDING_CHATS: Readonly<Record<string, string>> = { Costs: 'CIV-7823' };
export const DECIDED_HELP = 'add "- Decided by: Ryan" or "- Decided by: Strategy, under CIV-<id>" under its heading';
export const NOT_RECORDED = 'not recorded';

export interface Decision { line: number; date: string; title: string; /** The items the heading names. */ items: string[]; /** "Ryan", "Strategy", "the manager"; null when the entry has no such line. */ by: string | null; /** The line's own words. */ said: string; lines: string[] }

const SETTLED = new RegExp(`^- Decided by: (?:Ryan|(?:Strategy|the manager|the (?:${Object.keys(DECIDING_CHATS).join('|')}) chat), under CIV-\\d+)(?=$|[.;]| \\()`);
const LINE = /^- Decided by: (.+)$/;

export function decisionsIn(text: string): Decision[] {
  const out: Decision[] = [];
  let inEntry = false;
  text.split('\n').forEach((l, i) => {
    if (/^#{1,3} /.test(l)) {
      const m = /^### (\d{4}-\d\d-\d\d)\b\W*(.*)$/.exec(l);
      inEntry = !!m;
      if (m) out.push({ line: i + 1, date: m[1], title: m[2], items: [...new Set(m[2].replace(/supersede[sd].*$/i, '').match(/\b(?:CIV|RYN)-\d+\b/g) ?? [])], by: null, said: '', lines: [l] });
    } else if (inEntry) out.at(-1)!.lines.push(l);
  });
  for (const d of out) {
    d.said = d.lines.flatMap(l => LINE.exec(l)?.[1] ?? [])[0]?.trim() ?? '';
    d.by = d.said ? /^(Ryan|Strategy|not recorded|[^.,;(]+)/.exec(d.said)![1].trim() : null;
  }
  return out;
}

/** "<file>:<line> <what is wrong>" for each new decision that doesn't say who made it. Names no title: they are private. */
export function decidedProblems(file: string, text: string): string[] {
  return decisionsIn(text).filter(d => d.date >= DECIDED_FROM).flatMap(d => {
    const said = d.lines.filter(l => /^\s*- Decided by:/.test(l));
    if (said.length === 1 && SETTLED.test(said[0])) return [];
    return [`${file}:${d.line} ${!said.length ? 'doesn\'t say who decided it' : said.length > 1 ? 'says who decided it more than once' : 'says who decided it in another form'}: ${DECIDED_HELP}`];
  });
}

/** Every line number of every decision, with who made it. */
export const deciderByLine = (text: string): Map<number, string> =>
  new Map(decisionsIn(text).flatMap(d => d.lines.map((_, i) => [d.line + i, d.said || NOT_RECORDED] as const)));

/** A name as it is compared: "the Costs chat", "Costs" and "costs" are one. */
export const deciderKey = (who: string): string => who.toLowerCase().replace(/^the\s+/, '').replace(/\s+chat$/, '').trim();

/** What one person or chat decided from one day to another (both counted), newest first. */
export const decidedBy = <D extends Pick<Decision, 'by' | 'date'>>(all: readonly D[], who: string, from: string, to: string): D[] =>
  all.filter(d => d.by != null && deciderKey(d.by) === deciderKey(who) && d.date >= from && d.date <= to).sort((a, b) => b.date.localeCompare(a.date));
