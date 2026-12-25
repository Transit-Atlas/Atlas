/**
 * CIV-7252: which Worker each of our addresses leads to, from Cloudflare's API. www hangs on a route, beta and the MCP on
 * custom domains; Cloudflare lists the two apart. .github/workflows/worker-routes.yml saves the list with every deploy, so the
 * uptime check, which asks for it when a bot check hides a page, holds no Cloudflare token.
 * Cloudflare answers with every address on the account, and this repo's logs and saved files are public: only OUR_HOSTS are
 * ever printed or saved, and no error repeats what Cloudflare sent.
 *
 *   CLOUDFLARE_API_TOKEN=... npx tsx scripts/ops/workerRoutes.ts worker-routes.json   (reads only; writes the list to that file)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { APEX_SITE_URL, BETA_SITE_URL, MCP_ORIGIN, SITE_URL } from '../../shared/rules/paths.ts';

const API = 'https://api.cloudflare.com/client/v4';
const ACCOUNT_ID = '334f99db1478f9e95eaea65b3b9e1fdd';
const ZONE_ID = '2c1b2366f08535a15e8d0ac5701d550b'; // transitatlas.fyi
const TIMEOUT_MS = 20_000;

/** The only addresses that may be printed or saved. */
const OUR_HOSTS: ReadonlySet<string> = new Set([SITE_URL, APEX_SITE_URL, BETA_SITE_URL, MCP_ORIGIN].map(url => new URL(url).host));

/** The saved list: when it was read, and the Worker behind each host (null: a route that is switched off). */
export interface WorkerRoutes { readAt: string; byHost: Readonly<Record<string, string | null>>; }

async function list<T>(path: string): Promise<T[]> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Cloudflare's API answered HTTP ${res.status} for ${path}`);
  // A parse error quotes the text it choked on, so it is never passed on.
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: T[] } | null;
  if (body?.success !== true || !Array.isArray(body.result)) throw new Error(`Cloudflare's API gave no list for ${path}`);
  return body.result;
}

export async function readWorkerRoutes(now = new Date()): Promise<WorkerRoutes> {
  const domains = await list<{ hostname: string; service: string }>(`/accounts/${ACCOUNT_ID}/workers/domains`);
  const routes = await list<{ pattern: string; script?: string | null }>(`/zones/${ZONE_ID}/workers/routes`);
  const byHost: Record<string, string | null> = Object.fromEntries(domains.map(d => [d.hostname, d.service]));
  // A route on the whole host wins over a custom domain; one on part of a host says nothing about the page.
  for (const r of routes) if (/^[^/*]+\/\*$/.test(r.pattern)) byHost[r.pattern.slice(0, -2)] = r.script ?? null;
  return { readAt: now.toISOString(), byHost: Object.fromEntries(Object.entries(byHost).filter(([host]) => OUR_HOSTS.has(host))) };
}

/** The daily deploy saves a list every morning; one older than this means it stopped. */
export const ROUTES_MAX_AGE_HOURS = 26;

/** The saved list, or why it can't be used: missing, not a list, or too old. */
export function savedWorkerRoutes(file: string | undefined, now: number): WorkerRoutes | { reason: string } {
  let saved: Partial<WorkerRoutes> | null;
  try {
    saved = JSON.parse(readFileSync(file ?? '', 'utf8'));
  } catch {
    return { reason: "the daily deploy's list of where each address leads is missing" };
  }
  const hours = (now - Date.parse(saved?.readAt ?? '')) / 3_600_000;
  if (!saved?.byHost || Number.isNaN(hours)) return { reason: "the daily deploy's list of where each address leads can't be read" };
  if (hours > ROUTES_MAX_AGE_HOURS) return { reason: `the daily deploy's list of where each address leads is ${Math.floor(hours)} hours old` };
  return saved as WorkerRoutes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  readWorkerRoutes().then(read => {
    for (const [host, worker] of Object.entries(read.byHost)) console.log(`${host}: ${worker ?? 'no Worker'}`);
    writeFileSync(process.argv[2]!, JSON.stringify(read));
  }).catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
