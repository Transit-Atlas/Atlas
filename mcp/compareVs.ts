/**
 * #1409 (CIV-4538): which routes meet the bar on both days (kept), only the first (dropped) or only the vs day and part of
 * the day (added), so a compare_agencies answer never has to infer it from two counts. A route is the same route on both
 * when its short name and mode match; each is named as the map names it.
 */
type Meeting = { route: string; mode?: string | null; longName?: string | null };
export function vsRouteLists(first: readonly Meeting[], vs: readonly Meeting[], name: (r: Meeting) => string) {
  const byRoute = (m: readonly Meeting[]) => new Map(m.map(r => [`${r.route}\u0000${r.mode ?? ''}`, name(r)]));
  const a = byRoute(first), b = byRoute(vs);
  return {
    routesKept: [...a].filter(([k]) => b.has(k)).map(([, n]) => n),
    routesDropped: [...a].filter(([k]) => !b.has(k)).map(([, n]) => n),
    routesAdded: [...b].filter(([k]) => !a.has(k)).map(([, n]) => n),
  };
}
