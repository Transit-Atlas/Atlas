/**
 * CIV-7579: what each of Atlas's addresses really runs after a deploy. The deploy's log used to say that the site ran the new
 * commit without asking it, and www had stayed on the old one.
 *
 *   WORKER_ROUTES_FILE=worker-routes.json npx tsx scripts/ops/deployed-commits.ts --sha <commit>   (reads only)
 *
 * One line per address, saying only what was read there. Cloudflare's bot check often answers GitHub's machines in an address's
 * place. That is never a match: the line says the address couldn't be asked, then what its Worker says at its own workers.dev
 * address and where Cloudflare's list says the address leads (workerRoutes.ts). Another commit, another Worker or no answer is
 * a warning; the run stays green, since each deploy step fails by itself.
 */
import { APEX_SITE_URL, BETA_SITE_URL, LIVE_READ_ORIGIN, MCP_ORIGIN, MCP_WORKERS_DEV_ORIGIN, SITE_BETA_WORKER_ORIGIN, SITE_LIVE_WORKER_ORIGIN, SITE_URL, apiPath } from '../../shared/rules/paths.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { readAnswer, withInternalFlag } from './uptime-check.ts';
import { savedWorkerRoutes, type WorkerRoutes } from './workerRoutes.ts';

export interface DeployedAddress {
  name: string; origin: string; path: string;
  /** The Worker's own workers.dev address, where the bot check doesn't stand in front of it. */
  workerOrigin?: string;
  /** The address only sends visitors on to this one, so it has no commit of its own. */
  sendsTo?: string;
}

const HEALTH = '/health?check=1';
export const DEPLOYED_ADDRESSES: readonly DeployedAddress[] = [
  { name: 'www', origin: SITE_URL, path: apiPath('version'), workerOrigin: SITE_LIVE_WORKER_ORIGIN },
  { name: 'The bare address', origin: APEX_SITE_URL, path: apiPath('version'), workerOrigin: SITE_LIVE_WORKER_ORIGIN, sendsTo: SITE_URL },
  { name: 'Beta', origin: BETA_SITE_URL, path: apiPath('version'), workerOrigin: SITE_BETA_WORKER_ORIGIN },
  { name: 'The hosted MCP', origin: MCP_ORIGIN, path: HEALTH, workerOrigin: MCP_WORKERS_DEV_ORIGIN },
  { name: 'atlas-live-read', origin: LIVE_READ_ORIGIN, path: HEALTH },
];

type Read = { commit: string } | { sentTo: string } | { botCheck: true } | { unread: string };
type Ask = (url: string) => Promise<Response>;

const COMMIT = /^[0-9a-f]{40}$/;
const askOnce: Ask = url => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'Atlas deploy check' } });

/** What one address answered: the commit it names, where it sends visitors, a bot check, or why it couldn't be read. */
async function readCommit(origin: string, path: string, ask: Ask): Promise<Read> {
  try {
    const res = await ask(withInternalFlag(origin + path));
    const to = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && to) return { sentTo: new URL(to, origin).origin };
    const { reason, botCheck } = readAnswer(res.status, res.headers);
    if (botCheck) return { botCheck: true };
    if (reason) return { unread: reason };
    const said = (await res.json().catch(() => null)) as { buildId?: unknown; build?: unknown } | null;
    const commit = said?.buildId ?? said?.build;
    return typeof commit === 'string' && COMMIT.test(commit) ? { commit } : { unread: 'the answer names no commit' };
  } catch (error) {
    return { unread: error instanceof Error ? error.message : String(error) };
  }
}

export interface DeployedLine { text: string; warn: boolean }

const runs = (commit: string, sha: string): string => `runs ${commit}${commit === sha ? '' : `, not ${sha}`}`;
const reasonOf = (read: Exclude<Read, { commit: string }>): string =>
  'botCheck' in read ? "Cloudflare's bot check answered" : 'sentTo' in read ? `it sends visitors to ${read.sentTo}` : read.unread;

export async function deployedLine(at: DeployedAddress, sha: string, routes: WorkerRoutes | { reason: string }, ask: Ask = askOnce): Promise<DeployedLine> {
  const own = await readCommit(at.origin, at.path, ask);
  if (at.sendsTo && 'sentTo' in own) {
    const right = own.sentTo === at.sendsTo;
    return { text: `${at.name} sends visitors to ${own.sentTo}${right ? '' : `, not ${at.sendsTo}`}.`, warn: !right };
  }
  if ('commit' in own) {
    return at.sendsTo ? { text: `${at.name} ${runs(own.commit, sha)}, and doesn't send visitors to ${at.sendsTo}.`, warn: true }
      : { text: `${at.name} ${runs(own.commit, sha)}.`, warn: own.commit !== sha };
  }
  const missed = `${at.name} couldn't be asked: ${reasonOf(own)}.`;
  if (!('botCheck' in own) || !at.workerOrigin) return { text: missed, warn: true };

  const worker = new URL(at.workerOrigin).host.split('.')[0]!, host = new URL(at.origin).host;
  const behind = await readCommit(at.workerOrigin, at.path, ask);
  const workerSays = 'commit' in behind ? `Its Worker ${worker}, at its own address, ${runs(behind.commit, sha)}` : `Its Worker ${worker} couldn't be asked either: ${reasonOf(behind)}`;
  const found = 'reason' in routes ? undefined : routes.byHost[host];
  const leads = 'reason' in routes ? `where ${host} leads isn't known: ${routes.reason}`
    : found ? `Cloudflare's list says ${host} leads to ${found === worker ? 'it' : `${found}, not ${worker}`}` : `Cloudflare's list doesn't show where ${host} leads`;
  return { text: `${missed} ${workerSays}, and ${leads}.`, warn: !('commit' in behind) || behind.commit !== sha || found !== worker };
}

/** Every address, asked once more after a wait when its line is a warning: a new version takes a moment to reach everyone. */
export async function deployedLines(sha: string, routes: WorkerRoutes | { reason: string }, ask: Ask = askOnce, waitMs = 30_000): Promise<DeployedLine[]> {
  const read = (at: DeployedAddress) => deployedLine(at, sha, routes, ask);
  const first = await Promise.all(DEPLOYED_ADDRESSES.map(read));
  if (!first.some(line => line.warn)) return first;
  await new Promise(done => setTimeout(done, waitMs));
  return Promise.all(DEPLOYED_ADDRESSES.map((at, i) => (first[i]!.warn ? read(at) : first[i]!)));
}

async function main(): Promise<void> {
  const i = process.argv.indexOf('--sha'), sha = i >= 0 ? process.argv[i + 1] : undefined;
  if (!sha || !COMMIT.test(sha)) throw new Error('--sha needs the full commit');
  console.log(`This deploy's commit: ${sha}`);
  for (const line of await deployedLines(sha, savedWorkerRoutes(process.env.WORKER_ROUTES_FILE, Date.now()))) console.log(`${line.warn ? '::warning::' : ''}${line.text}`);
}

if (ranDirectly(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
