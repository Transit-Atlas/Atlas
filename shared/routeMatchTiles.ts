/**
 * CIV-7896: routeTextMatchRank's rule (routeMatch.ts) for the map's line filter, which reads route tiles: a typed text keeps the lines of the routes
 * the search lists for it. It looked only at the number and the hidden route ID, so typing a route's name emptied the map.
 *
 * A tile expression can only look for text as it is stored, so the typed text is tried in each way it may be written (routeNumberSpellings, folded, and
 * with hyphens for its spaces). `alsoRoutes` (agency::routeId) are the routes found by a name spelled another way in the tiles, accents above all; the
 * map reads them from the loaded agencies (useNamesTilesMiss). routeMatchTiles-7896.test.ts holds the search and the map together.
 */
import { ROUTE_NUMBER_PREFIXES } from './publishedRouteNumber';
import { stripLeadingZeros } from './routeMatch';
import { routeNumberSpellings, searchFold } from './searchFold';

type Expression = [string, ...unknown[]];

const text = (prop: string): Expression => ['downcase', ['coalesce', ['get', prop], '']];
const has = (needle: string, where: Expression): Expression => ['>=', ['index-of', needle, where], 0];
const starts = (needle: string, where: Expression): Expression => ['==', ['index-of', needle, where], 0];

const SHORT = text('routeShortName'), LONG = text('routeLongName');
const blank = (field: Expression): Expression => ['==', field, ''];

/** publishedRouteNumber, from a tile: the number, or where it is blank the one the name starts with. */
const NUMBER: Expression = ['case', ['!', blank(SHORT)], SHORT, ...ROUTE_NUMBER_PREFIXES.flatMap(prefix => {
  const from = prefix.length, end: Expression = ['index-of', ' ', LONG, from];
  return [
    ['all', starts(prefix, LONG), ['>', ['length', LONG], from], ['in', ['slice', LONG, from, from + 1], ['literal', [...'0123456789']]]],
    ['slice', LONG, from, ['case', ['==', end, -1], ['length', LONG], end]],
  ];
}), ''];

/** The tile filter that keeps the routes a typed text finds, and an agency's whole network where its slug starts with it. */
export function routeTextTileFilter(typed: string, alsoRoutes: readonly string[] = []): Expression {
  const q = searchFold(typed), raw = typed.trim().toLowerCase();
  if (!q) return ['literal', false] as unknown as Expression;
  const written = [...new Set([raw, q, q.replaceAll(' ', '-')])];
  const numbers = [...new Set([...routeNumberSpellings(typed), ...written, stripLeadingZeros(q)])];
  return ['any',
    ...numbers.map(n => has(n, NUMBER)),
    // The route ID counts only where riders see it: as the number of a route with no number or name (#1183).
    ...written.map(id => ['all', blank(SHORT), blank(LONG), has(id, text('routeId'))]),
    ...(q.length >= 2 ? written.map(name => has(name, LONG)) : []),
    ...written.map(both => ['all', ['!', blank(SHORT)], ['!', blank(LONG)], starts(both, ['concat', SHORT, ' ', LONG])]),
    ...written.map(slug => starts(slug, text('agencySlug'))),
    ...(alsoRoutes.length ? [['in', ['concat', ['get', 'agencySlug'], '::', ['get', 'routeId']], ['literal', alsoRoutes]]] : []),
  ];
}
