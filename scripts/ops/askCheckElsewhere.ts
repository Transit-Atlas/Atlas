/**
 * CIV-7858: whether a quote the reviewer found to be Ryan's can be set aside as being about another item. It can only where every place
 * on the item with those words is in one plain run of text that names the other item, on a line that never gives this item's number.
 * Plain is spelled out below; any other mark ends the run, so two sentences are never read as one. Whatever is unclear is refused, which
 * only sends the case to the manager: a wrong yes would drop an ask of his.
 */

const letter = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ');
/** Letters written as codes, wide or accented, as plain ones. */
const decoded = (s: string) => s.replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => letter(parseInt(h, 16))).replace(/&#(\d+);?/g, (_, d: string) => letter(Number(d))).replace(/&(?:[a-z]+;|nbsp|shy)/gi, ' ')
  .normalize('NFKD').replace(/\p{M}/gu, '');
/** A link as the words it shows; only one with a simple text and address. */
const simpleLinks = (s: string) => s.replace(/\[([\p{Script=Latin}\d]+(?:[ -][\p{Script=Latin}\d]+)*)\]\(<?https?:\/\/[\w./-]+>?\)/gu, '$1');
/** Runs of letters, digits, spaces, commas, quotation marks, apostrophes, round brackets and single hyphens inside a word. */
const PLAIN_RUN = /(?:[\p{Script=Latin}\d ,"“”'’()]|(?<=[\p{Script=Latin}\d])-(?=[\p{Script=Latin}\d]))+/gu;

/** The ways a place can hide the words, each taken out: comments, footnotes, links of either kind, tags and list numbers. */
const HIDING: Array<(s: string) => string> = [
  s => s.replace(/<!--[\s\S]*?-->/g, ''),
  s => s.replace(/\[\^[^\]\n]*\]/g, ''),
  s => s.replace(/\]\(<?[^)\n]*>?\)/g, ']').replace(/\][ ]?\[[^\]\n]*\]/g, ']'),
  s => s.replace(/<\/?[a-z][^<>]*>/gi, ''),
  s => s.replace(/^[\s>]*(?:[-*+]|\w{1,3}[.)])\s+/gm, ''),
];
/** Letters alone, so no mark, number, space or line break can hide the words. */
const letters = (s: string) => decoded(s).toLowerCase().replace(/[^a-z]+/g, '');

function timesIn(text: string, find: string): number {
  let n = 0;
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + 1)) n++;
  return n;
}
/** Every number in the text, without leading zeros, also where marks or a tag split it. */
const numbersIn = (s: string) => [s, HIDING.reduce((t, take) => take(t), s).replace(/[*_~`\\]/g, '')].flatMap(t => (decoded(t).match(/\d+/g) ?? []).map(n => n.replace(/^0+(?=\d)/, '')));
const numberOf = (id: string) => id.replace(/\D+/g, '');
const spaced = (s: string) => ` ${s.toLowerCase().replace(/[^\p{Script=Latin}\d]+/gu, ' ').trim()} `;
/** The run without what stands in quotation marks, or null where one is left open. */
function outsideQuotes(run: string): string | null {
  const rest = run.replace(/"[^"“”]*"|“[^"“”]*”/g, ' ');
  return /["“”]/.test(rest) ? null : rest;
}

/** Why these words can't be set aside as being about `about`, or null. */
export function notElsewhere(words: string, about: string, item: { id: string; title: string; source: string }): string | null {
  const w = letters(words), whole = spaced(words), own = numbersIn(words);
  if (!w) return 'it has no words to look for on this item';
  if (/(?<![a-z])(?:civ|ryn)(?![a-z])|#\s*\d/i.test(decoded(words)) || [about, item.id].some(id => own.includes(numberOf(id)))) return 'its own words name an item';
  if (letters(item.title).includes(w)) return 'it is in this item\'s title';
  const found: Array<{ line: string; run: string }> = [];
  for (const line of item.source.split(/[\r\n\u2028\u2029]+/))
    for (const [run] of simpleLinks(line).matchAll(PLAIN_RUN)) if (spaced(run).includes(whole)) found.push({ line, run });
  // Every place that may have the words, however they are marked up, has to be one of those runs.
  const texts = [(s: string) => s, ...HIDING, (s: string) => HIDING.reduce((t, take) => take(t), s)];
  if (!found.length || texts.some(read => timesIn(letters(read(item.source)), w) !== found.length)) return 'a place on this item has it in a form that can\'t be read as one sentence';
  if (found.some(({ line }) => numbersIn(line).includes(numberOf(item.id)))) return 'a line that gives it as his has this item\'s number too';
  const named = new RegExp(`(?<![\\p{L}\\d-])${about}(?![\\p{L}\\d-])`, 'u');
  if (!/^(?:CIV|RYN)-\d+$/.test(about) || found.some(({ run }) => !named.test(outsideQuotes(run) ?? ''))) return 'a sentence that gives it as his doesn\'t name that item';
  return null;
}
