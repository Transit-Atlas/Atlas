import { routeLabels } from '../shared/format';

/**
 * CIV-3507/3508/3509: a route as the map and cards label it ("Viva Blue", not the feed's "blue" / "VIVA BLUE"), from the
 * shared routeLabels. Every MCP answer that names a route for a reader goes through this; routeNameGuard fails on a raw
 * long name in a tool's output. A `route` field that other tools take back keeps the feed's code.
 */
export const routeName = (agency: { slug: string; name: string }, shortName: string, longName: string | null | undefined): string =>
  routeLabels({ shortName, longName: longName ?? null, agencySlug: agency.slug, agencyName: agency.name }).text;
