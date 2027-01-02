/**
 * CIV-8274: how many requests www and beta got, by hour and by the answer's status, from Cloudflare's own count (its GraphQL analytics,
 * the account's `httpRequestsAdaptiveGroups`). The daily health check reads the server errors from it, and the hourly traffic check
 * the total. Cloudflare keeps these anyway: our Workers save nothing for it. Counts only, with no visitor or address.
 */
import { APEX_SITE_URL, BETA_SITE_URL, SITE_URL } from '../../shared/rules/paths.ts';

const DAY_MS = 86_400_000;
const host = (url: string) => new URL(url).host;
/**
 * `limit`: requests in 24 hours that count as a spike. From Cloudflare's count for December 26 to January 2: www had 4,757 to 16,415
 * on an ordinary day (about 12,000 in the middle) and beta 717 to 3,711. Both limits are about three times that and more than twice
 * the busiest. The one spike that week, our own checks during the move, gave 61,536 and 51,794.
 */
export const SITES = [
  { site: 'www', hosts: [host(SITE_URL), host(APEX_SITE_URL)], limit: 36_000 },
  { site: 'beta', hosts: [host(BETA_SITE_URL)], limit: 12_000 },
] as const;
export type Site = (typeof SITES)[number];
const HOSTS = SITES.flatMap(s => [...s.hosts]);
/** The most rows Cloudflare answers one question with. */
export const ROWS = 10_000;

export interface SiteRequests { host: string; /** ISO, the hour's start. */ hour: string; status: number; requests: number }
export type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;

/** A question about our addresses between two times. `eyeball`: asked by a visitor, not by another Worker. */
export const requestsQuery = (dimensions: string, limit: number, more = ''): string =>
  `query($a:String!,$from:Time!,$to:Time!,$h:[String!]){viewer{accounts(filter:{accountTag:$a}){r:httpRequestsAdaptiveGroups(limit:${limit}${more},filter:{datetime_geq:$from,datetime_lt:$to,clientRequestHTTPHost_in:$h,requestSource:"eyeball"}){count dimensions{${dimensions}}}}}}`;
export type RequestsAnswer<D> = { viewer: { accounts: Array<{ r: Array<{ count: number; dimensions: D }> }> } };

/** The last `days` times 24 hours, asked a day at a time. Throws when Cloudflare refuses a day or cuts one short, so a count is never partly there. */
export async function siteRequests(graphql: Graphql, account: string, now: number, days: number): Promise<SiteRequests[]> {
  const q = requestsQuery('clientRequestHTTPHost datetimeHour edgeResponseStatus', ROWS);
  const answers = await Promise.all(Array.from({ length: days }, async (_, i) => {
    const d = await graphql<RequestsAnswer<{ clientRequestHTTPHost: string; datetimeHour: string; edgeResponseStatus: number }>>(q, { a: account, h: HOSTS, from: new Date(now - (i + 1) * DAY_MS).toISOString(), to: new Date(now - i * DAY_MS).toISOString() });
    const rows = d.viewer.accounts[0]?.r;
    if (!rows) throw new Error('Cloudflare gave no figures for the account');
    if (rows.length >= ROWS) throw new Error('Cloudflare cut its answer short, so the requests can\'t be added up');
    return rows.map(r => ({ host: r.dimensions.clientRequestHTTPHost, hour: r.dimensions.datetimeHour, status: r.dimensions.edgeResponseStatus, requests: r.count }));
  }));
  return answers.flat();
}

/** One site's rows. Both sites are asked for something every hour of the day, so none at all in the last 24 hours is a missing count, not a quiet day. */
export function siteRows(site: Site, rows: readonly SiteRequests[], now: number): SiteRequests[] {
  const ours = rows.filter(r => (site.hosts as readonly string[]).includes(r.host));
  if (!ours.some(r => Date.parse(r.hour) > now - DAY_MS)) throw new Error(`Cloudflare gave no requests for ${site.site} in the last 24 hours`);
  return ours;
}

/** Each site's requests in each of the last `days` times 24 hours, the newest first. */
export function requestsByDay(rows: readonly SiteRequests[], now: number, days: number): Array<{ site: Site; days: number[] }> {
  return SITES.map(site => {
    const totals = Array<number>(days).fill(0);
    for (const r of siteRows(site, rows, now)) {
      const ago = Math.floor((now - Date.parse(r.hour)) / DAY_MS);
      if (ago >= 0 && ago < days) totals[ago] += r.requests;
    }
    return { site, days: totals };
  });
}
