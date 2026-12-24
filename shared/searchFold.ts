/** Letters that don't split into a plain letter and an accent, as people type them without a French or Nordic keyboard. */
const PLAIN_LETTERS: Readonly<Record<string, string>> = { œ: 'oe', æ: 'ae', ø: 'o', ß: 'ss', đ: 'd', ł: 'l' };

/**
 * The one folding every search box uses (CIV-6193, CIV-6120): lower case, accents removed, curly apostrophes straight, and
 * hyphens, slashes and runs of spaces as single spaces, so "societe" finds "Société", "coeur" finds "Cœur" and "saint jerome"
 * finds "Saint-Jérôme". Fold the typed text and the field alike, slugs included. Guard: searchFold.test.ts.
 */
export function searchFold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[œæøßđł]/g, c => PLAIN_LETTERS[c])
    .replace(/\u2019/g, "'")
    .replace(/[-\u2010-\u2015\u2212/]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * A route number with its separators closed up, so "50U", "50 U" and "50-U" are one number (#1774). A hyphen or slash between
 * two digits stays a separator: "1-2" is never 12.
 */
export function compactRouteNumber(text: string): string {
  return searchFold(text.replace(/(\d)[-\u2010-\u2015\u2212/](?=\d)/g, '$1.')).replace(/\s+/g, '');
}

/**
 * The ways a typed route number may be stored, for the map's line filter, which can only look for text as it is: as typed,
 * and, where a number meets a letter ("50U", "50 U", "50-U"), joined, spaced and hyphenated.
 */
export function routeNumberSpellings(typed: string): string[] {
  const q = typed.trim().toLowerCase(), parts = /^(\d+)[\s-]*([a-z]+)$/.exec(searchFold(typed));
  return [...new Set([q, ...(parts ? ['', ' ', '-'].map(gap => `${parts[1]}${gap}${parts[2]}`) : [])])];
}

/** Whether any of the texts holds what was typed, both folded. Nothing typed matches everything; only separators typed, nothing. */
export function searchFinds(typed: string, texts: readonly (string | null | undefined)[]): boolean {
  if (!typed.trim()) return true;
  const q = searchFold(typed);
  return q !== '' && texts.some(t => t != null && searchFold(t).includes(q));
}

/**
 * CIV-6427 (Ryan picked "1": typing "Saint-Denis" also finds "St-Denis"): the whole words Saint, Sainte, Ste and St, as one
 * spelling is written for another. Every search that folds them reads this one pattern: the map's search (saintFold) and
 * the MCP's stop names (stopNameText). "St" can also mean Street, so a Saint search may list a "Denis St" too (as asked).
 */
export const SAINT_WORDS = /\b(?:sainte|saint|ste|st)\b\.?/g;

/** A folded text with Saint, Sainte, Ste and St as one word, "st", for matching only; never shown. */
export const saintFold = (folded: string): string => folded.replace(SAINT_WORDS, 'st');

/** Whether a word is one of the Saint spellings. */
export const isSaintWord = (word: string): boolean => /^(?:sainte|saint|ste|st)$/.test(word);
