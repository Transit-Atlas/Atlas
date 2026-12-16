/**
 * The one folding every search box uses: lower case, accents removed, and hyphens, slashes and
 * runs of whitespace as single spaces, so "societe" finds "Société", "50-U" is "50 U", and a
 * leading space changes nothing. Fold the query and the field alike, slugs included.
 */
export function searchFold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-\u2010-\u2015\u2212/]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
