#!/usr/bin/env npx tsx
/**
 * CIV-8274: once an hour, whether www or beta had far more requests than usual in the last 24 hours. Both are on Cloudflare, so the
 * count is Cloudflare's own (siteRequests.ts). The Motions repo's hourly check, which did this until the move, counts Vercel's
 * requests and sees almost none of ours. Over a limit, it opens one issue in Transit-Atlas/Atlas-Internal; the issue closes itself
 * once both are back under.
 *
 * Like the Motions check's, the issue names the busiest hours, pages and browser names, so a robot can be told from visitors. The
 * issues repo is private and the run's log is public, so the pages and names go in the issue only. It never asks for an address.
 * A count that can't be read, or that is missing for a site, stops the check with an error. It never passes as "no spike".
 *
 *   npx tsx scripts/ops/site-traffic-check.ts [--dry-run]
 *
 * Env: CLOUDFLARE_API_TOKEN (Account Analytics read), CLOUDFLARE_ACCOUNT_ID, ISSUES_TOKEN. No token value is printed.
 */
import { ranDirectly } from '../lib/ranDirectly.ts';
import { graphql } from './cloudflareAnalytics.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';
import { SITES, requestsQuery, siteRows, siteRequests, type RequestsAnswer, type SiteRequests } from './siteRequests.ts';

export const TRAFFIC_ISSUE_TITLE = 'Bot traffic: far more requests than usual';
const DAY_MS = 86_400_000;

export interface SiteTraffic { site: string; limit: number; requests: number; busiest: Array<[string, number]>; /** From the issue's own questions; absent when they couldn't be read. */ pages?: Array<[string, number]>; browsers?: Array<[string, number]> }
const fmt = (n: number) => n.toLocaleString('en-US');

/** Each site's requests in the last 24 hours, and its three busiest hours. */
export function siteTraffic(rows: readonly SiteRequests[], now: number): SiteTraffic[] {
  return SITES.map(s => {
    const hours = new Map<string, number>();
    for (const r of siteRows(s, rows, now)) hours.set(r.hour, (hours.get(r.hour) ?? 0) + r.requests);
    return { site: s.site, limit: s.limit, requests: [...hours.values()].reduce((n, x) => n + x, 0), busiest: [...hours].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3) };
  });
}

export const overLimit = (all: readonly SiteTraffic[]): SiteTraffic[] => all.filter(t => t.requests > t.limit);
export const trafficLine = (t: SiteTraffic): string => `${t.site}: ${fmt(t.requests)} requests in the last 24 hours (limit ${fmt(t.limit)})`;
export const trafficMarker = (over: readonly SiteTraffic[]): string => `<!-- site-traffic: ${over.map(t => t.site).sort().join(',')} -->`;
export function markedSites(body: string | null | undefined): string[] {
  return /<!-- site-traffic: ([^>]*) -->/.exec(body ?? '')?.[1].split(',').filter(Boolean) ?? [];
}

/** What a visitor sent is shown as plain code, so it can't link, mention anyone or break the list. */
const listed = (top: SiteTraffic['pages']): string => top ? top.map(([name, n]) => `\`${name.replace(/[`\r\n]/g, ' ').slice(0, 150) || '(none)'}\` ${fmt(n)}`).join('; ') || 'none' : 'couldn\'t be read';

/** The pages and browser names asked with most, for the issue. Only detail: the alarm goes out without it. */
async function withDetail(account: string, t: SiteTraffic, now: number): Promise<SiteTraffic> {
  const hosts = SITES.find(s => s.site === t.site)!.hosts;
  const top = async (dimension: 'clientRequestPath' | 'userAgent') => {
    const d = await graphql<RequestsAnswer<Record<string, string>>>(requestsQuery(dimension, 10, ',orderBy:[count_DESC]'), { a: account, h: hosts, from: new Date(now - DAY_MS).toISOString(), to: new Date(now).toISOString() });
    return d.viewer.accounts[0].r.map((r): [string, number] => [r.dimensions[dimension], r.count]);
  };
  const [pages, browsers] = await Promise.all((['clientRequestPath', 'userAgent'] as const).map(d => top(d).catch((e: unknown) => { console.log(`::warning::${d} not read: ${e instanceof Error ? e.message : e}`); return undefined; })));
  return { ...t, pages, browsers };
}

export function trafficIssueBody(over: readonly SiteTraffic[], runUrl?: string): string {
  return [
    'The hourly traffic check (CIV-8274) counted far more requests than usual:',
    '',
    ...over.flatMap(t => [
      `- **${trafficLine(t)}**`,
      `  - Busiest hours (UTC): ${t.busiest.map(([h, n]) => `${h.slice(0, 16).replace('T', ' ')}, ${fmt(n)}`).join('; ')}`,
      `  - Pages asked for most: ${listed(t.pages)}`,
      `  - Browsers and robots: ${listed(t.browsers)}`,
    ]),
    ...(runUrl ? ['', `Run: ${runUrl}`] : []),
    '',
    'This issue closes itself when both sites are back under their limits.',
    trafficMarker(over),
  ].join('\n');
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) throw new Error('CLOUDFLARE_ACCOUNT_ID is not set');
  const now = Date.now();
  const all = siteTraffic(await siteRequests(graphql, account, now, 1), now);
  const over = overLimit(all);
  for (const t of all) console.log(`${trafficLine(t)}${over.includes(t) ? ', OVER' : ''}`);
  if (dryRun) {
    // A hand run says whether the issue's detail can be read, not what it holds: this log is public.
    const got = await withDetail(account, all[0], now);
    console.log(`Dry run: ${over.length ? `would open or update the issue for ${over.map(t => t.site).join(' and ')}` : 'no issue needed'}. Detail for an issue: ${got.pages?.length ?? 'no'} pages, ${got.browsers?.length ?? 'no'} browser names.`);
    return;
  }
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const open = await findOpenIssueByTitle(TRAFFIC_ISSUE_TITLE);
  const action = oneIssueAction(over.map(t => t.site), open ? markedSites(open.body) : null);
  const body = action === 'open' || action === 'update' ? trafficIssueBody(await Promise.all(over.map(t => withDetail(account, t, now))), runUrl) : '';
  const counts = all.map(trafficLine).join('; ');
  await applyIssueAction(action, { title: TRAFFIC_ISSUE_TITLE, body, open, updateNote: `Now: ${counts}.`, closeNote: `Back under the limits: ${counts}.` });
}

if (ranDirectly(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
