/**
 * CIV-7709: words that may be Ryan's in the forms readHisWords can't read: a quote over two lines or on the lines after his name,
 * single quotation marks or none, "he said", a doubled quotation mark, and "Ryan picked 1" with no words. Nothing here is taken as
 * his: the reviewer decides each one, so none is passed over without a trace.
 */
import { HIS_LINE, NOT_HIS, QUOTED, readHisWords, SENTENCE_END, SPOKE, unquoted, WRITTEN_FOR_HIM, type OtherQuote } from './ryanWords';

export const WHY_LINES = 'it runs over two lines, or stands on a line after his name';
export const WHY_MARKS = 'it has single quotation marks, or a doubled one';
export const WHY_NO_MARKS = 'it says what Ryan said or asked for, without quotation marks';
export const WHY_PICK = 'it says he picked a number, and gives no words of his: judge what that option said';
export const WHY_HE = 'it follows "he" or "his", or more of his words on the line, so it may be his too';

const NAME = /\b(?:Ryan|RYAN)\b|\b[Hh]is (?:exact )?words\b/g;
/** A link reads as its own words, so an address never counts as text or as a colon. */
const unlinked = (s: string) => s.replace(/\[([^\]\n]*)\]\(<?[^)\n]*>?\)/g, '$1');
/** Words alone, so a line break, a mark or a link between them doesn't matter. */
export const flat = (s: string) => unlinked(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const LIST_ITEM = /^\s*(?:>\s*)*(?:[-*]|\d+[.)])\s+/;
/** How much of an unquoted line is kept: enough to find it on the item. */
const LONG = 300;
const tidy = (s: string) => s.replace(/^[\s>*_]+|[\s*_]+$/g, '').slice(0, LONG).trim();
/** `""x"` is one quote with a mark too many (CIV-6082). */
const singled = (line: string) => line.replace(/""+(?=\S)/g, '"').replace(/(?<=\S)""+/g, '"');
const marks = (line: string) => line.replace(/\\"/g, '').replace(/(?<=\d)"(?=[\s,.;)]|$)/g, '');
/** A quotation mark that opens on this line and doesn't close on it. An inch mark isn't one. */
const leftOpen = (line: string) => { const m = marks(line); return (m.match(/"/g) ?? []).length % 2 === 1 || (m.match(/“/g) ?? []).length > (m.match(/”/g) ?? []).length; };

/** Only a sentence that starts with him says what he said: "the build Ryan approved" and "unless Ryan wants" don't. */
const SAID = new RegExp(`^[\\s*_>+#\\d.)-]*(?:Ryan|RYAN)(?:,[^,:"]{1,30},)?(?: (?:also|already|just|then|has|had))* (?:${SPOKE.slice(3, -1)}|wants|wanted|prefers|preferred|complained|decided)\\b`);
/** A line that opens with him and leads into what he said: "Ryan, December 21, three points on the chart:", "His words:". */
const LEADS = new RegExp(`(?:^[\\s*_>+#-]*(?:Ryan|RYAN)(?:[\\s*]*[,:]|(?: (?:also|then|just))* ${SPOKE}\\b|['’]s (?:exact |own )?(?:words|repl(?:y|ies)|answers?|picks?|choices?|requests?|asks?|notes?|comments?|feedback)\\b)|\\b[Hh]is (?:exact |own )?(?:words|reply|answers?|picks?)\\b[^:]*:[\\s*_]*$)`);
/** His name, a date or where he said it, and a colon: "Ryan, December 24, in the manager window: ...". */
const HEADER = /^[\s*_>+#-]*(?:Ryan|RYAN)(?:[\s,*]|\([^)]*\)|\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2,8}\.? \d{1,2}|\d{4}|through Questions|in the [\w ]{1,25}(?:window|chat))*:[\s*]*(?=[^\s*"“'‘])(.+)$/;
/** "Ryan's answer (Questions chat, Dec 25): 1, the faded lines ship now.": how the Questions chat writes up every answer. */
const ANSWER = /\b(?:Ryan|RYAN)['’]s (?:own |final )?(?:answers?|picks?|choices?|reply)\b(?:\([^)\n]*\)|(?!\.[\s*])[^:"“\n(]){0,120}:[\s*]*(?=[^\s*"“'‘]).+$/;
const HE_SAID = new RegExp(`\\b(?:[Hh]e\\b(?:[^."“]{0,60} )?${SPOKE}\\b|[Hh]is (?:[\\w-]+ )?(?:follow-up|reply|answer|question|request|complaint)\\b)[^."“]{0,60}["“]`, 'g');
const PICKED = /\b(?:Ryan|RYAN|[Hh]e)\b[^."“\n]{0,60}?\b(?:picked|chose|selected|went with|answered|said)(?:[\s:*#(]|option|pick|no\.)*?((?:\d{1,2}|[A-D])\b)(?![\d:%]|\.\d| (?:routes?|cards?|buses|min))/g;
const SINGLE = /(?<![\w'’])['‘]([^\s'‘’](?:[^'‘’]|['’](?=\w))*)['’](?!\w)/g;

/** Every passage of these forms, less what readHisWords already lists. */
export function readMissedWords(text: string): OtherQuote[] {
  const known = readHisWords(text), out = new Map<string, OtherQuote>();
  const listed = [...known.his, ...known.others].map(q => flat(q.words));
  const add = (words: string, sentence: string, why: string) => {
    const w = tidy(words), f = flat(w);
    if (!f || listed.some(l => l === f || (f.includes(' ') && ` ${l} `.includes(` ${f} `))) || [...out.keys()].some(k => flat(k) === f)) return;
    out.set(w, { words: w, sentence: tidy(sentence), why, settled: false });
  };
  /** A pick is kept as its whole sentence, so two picks of one number stay two. The same sentence further on is another pick: the line before says which. */
  const addPick = (i: number, sentence: string) => {
    const again = [...out.values()].some(q => q.why === WHY_PICK && flat(q.words) === flat(tidy(sentence)));
    if (!again) return add(sentence, sentence, WHY_PICK);
    const above = tidy(lines.slice(0, i).findLast(l => flat(l)) ?? '');
    const under = `said again, under "${above.slice(0, 80)}"`;
    let n = 1, words = `${tidy(sentence)} (${under})`;
    while ([...out.keys()].some(k => flat(k) === flat(words))) words = `${tidy(sentence)} (${under}, ${++n})`;
    out.set(words, { words, sentence: tidy(sentence), why: WHY_PICK, settled: false });
  };
  /** The words a line gives when his name leads into it: its quotes, or all of it. */
  const given = (line: string): string[] => {
    const quoted = readHisWords(`Ryan: ${singled(line).replace(LIST_ITEM, '')}`).his.map(q => q.words);
    return quoted.length ? quoted : [line.replace(LIST_ITEM, '')];
  };
  const lines = unlinked(text).split('\n');
  // "He" on an item is Ryan once the text has named him.
  const first = lines.findIndex(l => /\bRyan\b/.test(l)), namedBy = (i: number) => first >= 0 && first <= i;
  const next = (i: number) => { let j = i + 1; while (j < lines.length && !lines[j].replace(/^[\s>]+/, '')) j++; return j; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], bare = unquoted(line);
    const names = [...bare.matchAll(NAME)].filter(n => !WRITTEN_FOR_HIM.test(bare.slice(0, n.index)) && !HIS_LINE.test(line.slice(n.index)));
    const sentenceOf = (at: number) => { const ends = [...bare.matchAll(new RegExp(SENTENCE_END.source, 'g'))].map(m => m.index + 1); return line.slice(Math.max(0, ...ends.filter(e => e <= at)), ends.find(e => e > at) ?? line.length); };

    const picks = new Set<string>();
    for (const m of bare.matchAll(PICKED)) {
      const his = /^R/.test(m[0]) || namedBy(i);
      // His own words for the pick may be listed already: in the same sentence, or on the line and starting with that number ("1 and next").
      if (his && !WRITTEN_FOR_HIM.test(bare.slice(0, m.index)) && !known.his.some(q => sentenceOf(m.index).includes(q.words) || (line.includes(q.words) && new RegExp(`^${m[1]}\\b`).test(q.words)))) picks.add(sentenceOf(m.index));
    }
    for (const sentence of picks) addPick(i, sentence);
    for (const m of singled(line).matchAll(HE_SAID)) {
      const from = m.index + m[0].length - 1, quote = [...singled(line).matchAll(QUOTED)].find(q => q.index === from);
      if (quote && namedBy(i)) add(quote[1] ?? quote[2], sentenceOf(m.index), WHY_HE);
    }
    if (!names.length || NOT_HIS.test(bare)) continue;
    const after = names[0].index + names[0][0].length;

    if (leftOpen(singled(line).slice(after))) {
      let whole = line, j = i;
      while (j + 1 < lines.length && lines[j + 1].trim() && j < i + 8 && leftOpen(singled(whole))) whole += ` ${lines[++j].replace(/^[\s>]+/, '').trim()}`;
      if (!leftOpen(singled(whole))) for (const words of given(whole.slice(after))) add(words, whole, WHY_LINES);
    }
    if (/:[\s*_]*$/.test(line) && LEADS.test(bare)) {
      // The lines his name leads into: one line, or a whole list or block quote.
      for (let j = next(i), top = j; j < lines.length; j = next(j)) {
        const listLike = LIST_ITEM.test(lines[j]) || /^\s*>/.test(lines[j]);
        if (j !== top && !listLike) break;
        for (const words of given(lines[j])) add(words, `${line} ${lines[j].trim()}`, WHY_LINES);
        if (!listLike) break;
      }
    } else if (/^\s*>/.test(lines[next(i)] ?? '') && !/^\s*>/.test(line) && LEADS.test(bare)) add(given(lines[next(i)])[0], `${line} ${lines[next(i)].trim()}`, WHY_LINES);

    // More quotes on a line that opens with him, past the first: "Ryan: "x". Earlier the same day: "y"", "Ryan said "x" by day and "y" by night".
    if (LEADS.test(bare)) for (const q of singled(line).matchAll(QUOTED)) {
      const lead = singled(line).slice(0, q.index);
      if (/:[\s*]*$/.test(lead) || /["”][^"“”:.]{1,40}\b(?:and|then|but)[\s*]*$/.test(lead)) add(q[1] ?? q[2], sentenceOf(q.index), WHY_HE);
    }
    if (/""/.test(line)) for (const q of readHisWords(singled(line)).his) add(q.words, line, WHY_MARKS);
    for (const m of bare.matchAll(SINGLE)) if (m.index >= after) add(m[1], sentenceOf(m.index), WHY_MARKS);
    const starts = [0, ...[...bare.matchAll(new RegExp(SENTENCE_END.source, 'g'))].map(m => m.index + 1)];
    for (const at of starts) {
      const sentence = sentenceOf(at);
      if (SAID.test(sentence) && !/["“]/.test(sentence) && !/^\W*picked \d/.test([...sentence.matchAll(PICKED)][0]?.[0].replace(/^.*?(?=picked)/, '') ?? '')) add(sentence, sentence, WHY_NO_MARKS);
    }
    const answer = ANSWER.exec(line);
    if (answer && !WRITTEN_FOR_HIM.test(bare.slice(0, answer.index))) add(answer[0], line, WHY_NO_MARKS);
    const header = HEADER.exec(line);
    if (header && !/["“]/.test(header[1]) && ![...header[0].matchAll(PICKED)].length && !/^\W*picked\b/.test(header[1])) add(header[1], line, WHY_NO_MARKS);
  }
  return [...out.values()];
}
