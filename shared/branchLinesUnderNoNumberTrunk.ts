/**
 * CIV-3777 (Brampton and TransLink 314 only, CIV-4956; agency config branchLinesUnderNoNumberTrunk): mark the listed routes' features so the route card
 * gives each branch its own line where the direction's main stretch has no number (#2086). Listed routes only, by short name:
 * stamping every route of the agency changed 338 rows on 62 routes for 10 card changes on 5 (dry run 47572867797).
 */
export function markBranchLinesUnderNoNumberTrunk(
  features: Array<{ properties: unknown }>,
  routes: readonly string[] | undefined,
): void {
  if (!routes?.length) return;
  const listed = new Set(routes);
  for (const feature of features) {
    const props = feature.properties as Record<string, unknown>;
    if (listed.has(String(props.routeShortName ?? ''))) props.branchLinesUnderNoNumberTrunk = true;
  }
}
