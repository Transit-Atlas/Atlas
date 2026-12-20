/**
 * The one list cut every MCP tool shares: a full list in the caller's order, cut to a limit, saying how many there
 * were, how many are shown, whether anything was left out and which rows past the cut tie with the last one shown.
 * It lives apart from toolHelpers.ts (which reads atlasData/) so the data layer can cut through it too, with no cycle.
 */
/** What one cut of a full list kept and left out: the rows shown, the full total, how many were shown, whether anything was left out, how many were, and the rows past the cut that tie with the last row shown (by `orderOf`, when one is given). */
export interface ListCut<T> {
  rows: T[];
  total: number;
  shown: number;
  leftOut: number;
  truncated: boolean;
  tiedAtCut: T[];
}
/**
 * `list` in the order the caller sorted it, at most `limit` rows from `offset`. `orderOf` reads the value each row
 * was ordered by, so a cut landing inside a tie group names the rows past it that share the last shown row's value;
 * without it there is no tie to name. Tools slice only through here, so the total, the shown count, what was left
 * out and any tie at the cut are worked out in one place.
 */
export function cutList<T>(list: readonly T[], limit: number, orderOf?: (x: T) => unknown, offset = 0): ListCut<T> {
  const from = Math.max(0, Math.floor(offset) || 0);
  const rows = list.slice(from, from + Math.max(0, Math.floor(limit)));
  const last = rows.at(-1);
  const tiedAtCut = orderOf && last !== undefined ? list.slice(from + rows.length).filter(x => Object.is(orderOf(x), orderOf(last))) : [];
  const leftOut = Math.max(0, list.length - from - rows.length);
  return { rows, total: list.length, shown: rows.length, leftOut, truncated: leftOut > 0, tiedAtCut };
}
