/**
 * CIV-6029: which quotes on a Linear item are Ryan's own words. Only a quote the text plainly gives as his is an ask
 * (CIV-7687). A quote near his name that isn't goes on a second list with its sentence and the reason, so nothing is
 * dropped without a trace: a draft of ours is settled by the text itself, and the rest the reviewer decides.
 */

export const QUOTED = /"((?:\\.|[^"\\])+)"|“([^”]+)”/g;
/** Where a line starts speaking of his words. */
const ATTRIBUTED = /\bRyan\b|\b[Hh]is (?:exact )?words|\bQuote:/g;
/** How far past that his words may start, when no colon leads into them. */
const NEAR = 160;
/** What may sit between two of his quotes in a row: `"a" and "b"`, `"a" / "b"`, `"a". Then: "b"`, `"1", confirmed as "b"`. */
const JOIN = /^[\s.,;:/*]*(?:(?:and|then|also|confirmed as)[\s.,;:/*]*)*$/i;
/** CIV-6640: a sentence end. His name never reaches across one to a quote (CIV-6453: "...an answer from Ryan for item 2. The one chat line saying "x"..."). */
export const SENTENCE_END = /(?<!\b(?:St|Ste|Dr|Mt|Ave|Rd|Blvd|No|Jr|Sr|Mr|Ms|Mrs|vs|e\.g|i\.e))[.!?][)\]*]*\s+(?=[A-Z*\[(])/;
/** CIV-6640: words that say a quote in the same sentence isn't his. */
export const NOT_HIS = /\b(?:claim(?:s|ed)?|chat line|not his|isn't his|no words of his|not Ryan's|isn't Ryan's)\b/i;
/** CIV-7004: his name as the one a line is written for ("For Ryan, one line when it ships: ..."), so what it quotes is our draft. */
export const WRITTEN_FOR_HIM = /(?<!\baccording )\b(?:for|to|tell(?:s|ing)?|told|ask(?:s|ed|ing)?)[\s*]+$/i;
/** CIV-7004: ...unless it goes on to give his answer ("Asked Ryan, who picked "1"") or his own rule ("No question for Ryan: his Dec 7 rule ("...")"). */
const HE_ANSWERS = /\b(?:who|his|said|says|picked|picks|chose|answer(?:s|ed)?|repl(?:y|ies|ied)|wrote|typed|confirmed)\b/i;
/**
 * CIV-6640: "Ryan's line" ("Ryan's draft line:", "Ryan's final line is") is the line we wrote for him, unless it goes on to give his answer.
 * CIV-7300: only a draft's own words may sit in between, and the line must be what is quoted: a colon, "is" or the quote comes after it, with
 * at most a short bracket first ("(draft)"), or our own note on it ("once it's live:"). "Ryan's note on line colour: "..."" is his.
 */
export const HIS_LINE = /^Ryan['’]s[\s*]+(?:(?:new|final|one|draft(?:ed)?|suggested|proposed)[\s*-]+){0,2}line(?:[\s*]*\([^()"“]{1,40}\))?(?:[\s*]*[:"“]|[\s*]+is\b|,?[\s*]+once\b[^:"“]*:)/i;
/** CIV-7687: "Ryan's line, <a note>:" is most often our draft ("replacing the earlier ones"), but it can be his ("on the map"), so the reviewer decides. */
const HIS_LINE_NOTED = /^Ryan['’]s[\s*]+(?:[\w-]+[\s*]+){0,2}line[\s*]*,[^:"“]*:/i;
/** A line's text with every quote blanked to the same length, so a quoted label's full stop or words never count. */
export const unquoted = (line: string): string => line.replace(QUOTED, m => ' '.repeat(m.length));

/** What he does with the words that follow: "Ryan said "x"", "he picked "x"". */
export const SPOKE = '(?:said|says|answered|replied|wrote|typed|asked|called|picked|chose|confirmed|approved)';
/** What holds his words: "his Dec 7 rule ("x")", "Ryan's complaint was "x"". */
const HOLDS = '(?:words|answers?|reply|replies|rules?|picks?|notes?|complaint|message|comments?|quote|correction|request|feedback|decision)';
/** CIV-7687: the words between his name and the quote that make the quote his; anything else ("approved dropping the sentence "x"") leaves it open. */
const GIVES_HIS_WORDS = [
  /:(?: (?:first|then|also))?$/i, // a colon leads into it
  /^(?:['’]s)?$/, // his name, then the quote
  new RegExp(`(?:^|\\b(?:he|who|and|then) )(?:(?:also|already|just|then|has|had) )*${SPOKE}(?: (?:option|pick))?(?: \\d+)?$`, 'i'),
  /^(?:said|wrote|answered|replied)\b[^,]{0,60},$/i, // "said of another route, "x""
  new RegExp(`(?:^['’]s|\\bhis)\\b[^;:]*\\b${HOLDS}(?: on)?(?: (?:is|was|are|were|said|says|reads?))?$`, 'i'),
  new RegExp(`(?:^['’]s|\\bhis)\\b[^;:]*\\b${HOLDS}\\b[^;:]{0,60} says$`, 'i'),
];
/** The words between, without links, brackets, dates, item numbers and markup, which say nothing on whose words follow. */
const between = (text: string): string => text
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\([^()]*\)/g, ' ').replace(/\b(?:CIV|RYN)-\d+\b|#\d+/g, ' ')
  .replace(/\b\d{4}-\d{2}-\d{2}\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}(?:, \d{4})?\b/g, ' ')
  .replace(/[*_("“)]/g, ' ').replace(/\s+/g, ' ').replace(/^(?:[\s,;–-]+)/, '').replace(/ ([,;:])/g, '$1').replace(/[,;]{2,}/g, ',').trim();
export const givesHisWords = (text: string): boolean => {
  const gap = between(text);
  return GIVES_HIS_WORDS.some(r => r.test(gap) || r.test(gap.replace(/[,;–-]+$/, '').trim()));
};
/** CIV-7687: "The line for Ryan says "x"": the line says it, not Ryan. */
const LINE_SAYS = /^[\s*]*(?:says?|said|reads?|is|was)\b/i;
/** His answer further on in a sentence whose first quote isn't his: 'asked about a row reading "x" and picked "y"'. */
const THEN_HE = /\b(?:he|who|and|then)\s+(?:(?:also|then|just)\s+)*(?:said|answered|replied|wrote|typed|picked|chose)[\s:,(*]*$/i;

export interface HisQuote { words: string; /** The first sentence it was read in. */ sentence: string; /** Every sentence that gives it as his. */ sentences: string[]; /** It came after a quote that isn't his (CIV-7687): records made before that never listed it. */ later?: boolean }
export interface OtherQuote { words: string; sentence: string; why: string; /** The text itself says it isn't his, so the reviewer only has to speak up if that is wrong; otherwise the reviewer decides. */ settled: boolean }

export const WHY_OURS = 'a line we wrote for Ryan';
export const WHY_MAYBE_OURS = 'it follows "Ryan\'s line" and a note, so it is probably a line we wrote for him';
export const WHY_SAYS_NOT = 'its sentence says it isn\'t his';
export const WHY_UNCLEAR = 'it is near his name, but nothing says the words are his';

/** Every quote beside Ryan's name: his own words, and the others with why they aren't taken as his. Words given as his anywhere are his. */
export function readHisWords(text: string): { his: HisQuote[]; others: OtherQuote[] } {
  const his = new Map<string, HisQuote>(), others = new Map<string, OtherQuote>();
  const giveHim = (words: string, sentence: string, later?: true) => {
    const seen = his.get(words), sentences = [...new Set([...(seen?.sentences ?? []), sentence])];
    his.set(words, seen && (later || !seen.later) ? { ...seen, sentences } : { words, sentence, sentences, ...(later ? { later } : {}) });
  };
  for (const line of text.split('\n')) {
    const bare = unquoted(line);
    const quotes = [...line.matchAll(QUOTED)].map(q => ({ start: q.index, end: q.index + q[0].length, words: (q[1] ?? q[2]).replace(/\\(.)/g, '$1').trim() }));
    for (const lead of line.matchAll(ATTRIBUTED)) {
      const from = lead.index + lead[0].length;
      if (quotes.some(q => q.start < lead.index && q.end > lead.index)) continue; // his name inside a quote
      // Only quotes in the lead's own sentence.
      const ends = bare.slice(from).search(SENTENCE_END);
      const stop = ends < 0 ? line.length : from + ends + 1;
      const begins = Math.max(0, ...[...bare.slice(0, lead.index).matchAll(new RegExp(SENTENCE_END.source, 'g'))].map(m => m.index + 1));
      // A line can quote a label before it gets to him ('Ryan, when told the "All routes" card is an agency card: "lmfao ..."'), so the
      // first quote after a colon wins. It must sit in that sentence; JOIN may then carry on past it ("x". Then: "y").
      const after = quotes.filter(q => q.start >= from);
      let at = after.findIndex(q => q.start < stop && /:[\s*]*$/.test(line.slice(from - 1, q.start)));
      if (at < 0) at = after.length && after[0].start < stop && after[0].start - from <= NEAR ? 0 : after.length;
      if (at === after.length) continue;
      const gap = bare.slice(from, after[at].start);
      const beforeName = bare.slice(begins, lead.index);
      const forHim = WRITTEN_FOR_HIM.test(beforeName) || HIS_LINE.test(line.slice(lead.index));
      const answers = HE_ANSWERS.test(WRITTEN_FOR_HIM.test(beforeName) ? gap.replace(LINE_SAYS, '') : gap);
      const why = NOT_HIS.test(bare.slice(begins, stop)) ? WHY_SAYS_NOT : forHim && !answers ? WHY_OURS
        : HIS_LINE_NOTED.test(line.slice(lead.index)) && !answers ? WHY_MAYBE_OURS
        : /^Ryan$/.test(lead[0]) && !givesHisWords(gap) ? WHY_UNCLEAR : null;
      const settled = why === WHY_OURS || why === WHY_SAYS_NOT;
      let k = at;
      for (; k < after.length && (k === at || JOIN.test(line.slice(after[k - 1].end, after[k].start))); k++) {
        const { words } = after[k], sentence = line.slice(begins, Math.max(stop, after[k].end)).trim();
        if (why) { if (!others.has(words) || (others.get(words)!.settled && !settled)) others.set(words, { words, sentence, why, settled }); } // the doubtful reading wins
        else giveHim(words, sentence);
      }
      if (why && why !== WHY_SAYS_NOT) for (; k < after.length && after[k].start < stop; k++) {
        if (THEN_HE.test(bare.slice(after[k - 1].end, after[k].start))) giveHim(after[k].words, line.slice(begins, stop).trim(), true);
      }
    }
  }
  return { his: [...his.values()], others: [...others.values()].filter(q => !his.has(q.words)) };
}

/** Every quote given as Ryan's in the text, in order, without repeats. */
export const ryanQuotes = (text: string): string[] => readHisWords(text).his.map(q => q.words);
