/**
 * CIV-7858: whether a quote the reviewer found to be Ryan's can be set aside as being about another item. It can only where every place
 * on the item with those words, in quotation marks or not, is one plain sentence that names the other item and not this one.
 * Anything unclear is refused, which only sends the case to the manager: a wrong yes would drop an ask of his.
 */
import { QUOTED, unquoted } from './ryanWords';

/** Letters written as codes, wide or accented, as plain ones. */
const decoded = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => letter(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => letter(Number(d))).replace(/&[a-z]+;/gi, ' ')
  .normalize('NFKD').replace(/\p{M}/gu, '');
const letter = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ');
const linkText = (s: string) => s.replace(/\[([^\]\n]*)\]\(<?[^)\n]*>?\)/g, '$1');
const noTags = (s: string) => s.replace(/<\/?[a-z][^<>]*>/gi, '');
/** Letters and digits alone, so no mark, space or line break can hide the words. */
const squashed = (s: string) => decoded(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Item numbers in any case and with any dash: "civ-1", "_CIV-1_", "CIV 1". */
const itemsIn = (s: string) => [...decoded(s).matchAll(/(?<![a-z0-9])(CIV|RYN)[\W_]{0,3}(\d+)/gi)].map(m => `${m[1].toUpperCase()}-${m[2]}`);
/** A sentence ends here, also before a small letter or a quote, and at a semicolon. Cutting once too often only refuses more. */
const ENDS = /[.!?;][)\]*_"'”’]*\s+/g;

function timesIn(text: string, find: string): number {
  let n = 0;
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + 1)) n++;
  return n;
}

const wordsOf = (s: string) => ` ${decoded(linkText(s)).toLowerCase().replace(/[*_~`\\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** A mark left open, a table or HTML: nothing says where this line's sentences end. */
const unclear = (line: string) => {
  const rest = line.replace(QUOTED, '');
  return /["“”]/.test(rest) || rest.includes('|') || /<\/?[a-z]/i.test(line);
};

/** Why these words can't be set aside as being about `about`, or null. */
export function notElsewhere(words: string, about: string, item: { id: string; title: string; source: string }): string | null {
  const w = squashed(words), whole = wordsOf(words);
  if (!w) return 'it has no words to look for on this item';
  if (itemsIn(words).length) return 'its own words name an item';
  if (squashed(item.title).includes(w)) return 'it is in this item\'s title';
  const found: string[] = [];
  for (const line of item.source.split(/[\r\n\u2028\u2029]+/)) {
    const cuts = [...unquoted(line).matchAll(ENDS)].map(m => m.index + m[0].length);
    const here = [0, ...cuts].map((from, i) => line.slice(from, cuts[i])).filter(s => wordsOf(s).includes(whole));
    if (here.length && unclear(line)) return 'it is in a table, or in a line whose sentences can\'t be told apart';
    found.push(...here);
  }
  // Every place that may have the words, however they are marked up, has to be one of those sentences.
  const places = [(s: string) => s, linkText, noTags, (s: string) => noTags(linkText(s))].map(read => timesIn(squashed(read(item.source)), w));
  if (!found.length || places.some(n => n !== found.length)) return 'a place on this item has it in a form that can\'t be read as one sentence';
  if (found.some(s => itemsIn(s).includes(item.id))) return 'a sentence that gives it as his names this item too';
  if (found.some(s => !itemsIn(linkText(unquoted(s))).includes(about))) return 'a sentence that gives it as his doesn\'t name that item';
  return null;
}
