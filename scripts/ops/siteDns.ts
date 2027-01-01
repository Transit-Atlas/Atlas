/**
 * CIV-7195: where www's record sends visitors, read from public DNS. A bot check answers GitHub's machines at www before
 * any page does, so the uptime check can't see from the page alone that the record points somewhere else. DNS has no bot
 * check. Right answers are the two hosts of the move (scripts/ops/site-switch.sh): a CNAME to Vercel (DNS only) or
 * addresses in Cloudflare's published ranges (proxied). Both are right at any time, so a switch raises nothing.
 *
 * CIV-7421: the bare address (transitatlas.fyi) too. A bare name can't hold a CNAME, so on Vercel its record is Vercel's address.
 *
 * It alerts only on an answer it was given. A resolver or a list that fails or is slow reads as "not read".
 *
 * It can't see: a Worker route removed or moved while the record stays proxied, another Vercel or Cloudflare site behind
 * the same kind of record, or a fault only some resolvers or places get.
 */
import { BlockList } from 'node:net';
import { APEX_SITE_URL, SITE_URL } from '../../shared/rules/paths.ts';

/** Asked in turn: the second only when the first gives no usable answer. Both give the same JSON. */
export const DOH_RESOLVERS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'] as const;
/** Cloudflare's own list of the addresses its proxy answers on. */
export const CLOUDFLARE_IPS_URL = 'https://api.cloudflare.com/client/v4/ips';
export const SITE_DNS_CHECKS = [
  { name: 'www DNS record', host: new URL(SITE_URL).host },
  { name: 'Bare address DNS record', host: new URL(APEX_SITE_URL).host },
] as const;
/** The A record Vercel gave the bare address, which a move back to Vercel puts in place again (CIV-6012). */
export const VERCEL_APEX_ADDRESS = '216.198.79.1';

const TIMEOUT_MS = 10_000;
const A = 1;
const CNAME = 5;
const NOERROR = 0;
const NXDOMAIN = 3;
/** Vercel's CNAME targets: cname.vercel-dns.com, or a project's own such as <id>.vercel-dns-017.com. */
const VERCEL_TARGET = /(^|\.)vercel-dns(-\d+)?\.com\.?$/i;

/** `reason` is why it is down, or null. `unread` says why nothing could be told, which is never an alarm. */
export interface SiteDnsResult { reason: string | null; unread?: string; }

type DnsRecord = { name: string; type: number; data: string };

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/dns-json' } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** The records of a name's A lookup (none when the name doesn't exist), or null when no resolver gave an answer. */
async function lookUp(host: string): Promise<DnsRecord[] | null> {
  for (const resolver of DOH_RESOLVERS) {
    const answer = await getJson<{ Status?: number; Answer?: DnsRecord[] }>(`${resolver}?name=${host}&type=A`);
    // SERVFAIL and the like are the resolver's trouble as often as ours, so the next one is asked.
    if (answer?.Status === NOERROR || answer?.Status === NXDOMAIN) return answer.Answer ?? [];
  }
  return null;
}

async function cloudflareRanges(): Promise<BlockList | null> {
  const body = await getJson<{ result?: { ipv4_cidrs?: string[] } }>(CLOUDFLARE_IPS_URL);
  const cidrs = body?.result?.ipv4_cidrs;
  if (!cidrs?.length) return null;
  try {
    const list = new BlockList();
    for (const cidr of cidrs) {
      const [address, bits] = cidr.split('/');
      list.addSubnet(address!, Number(bits));
    }
    return list;
  } catch {
    return null;
  }
}

export async function siteDnsCheck(host: string): Promise<SiteDnsResult> {
  const records = await lookUp(host);
  if (!records) return { reason: null, unread: 'no DNS resolver answered' };
  const bare = (name: string) => name.replace(/\.$/, '').toLowerCase();
  // The name's own record. A proxied name has none: Cloudflare answers with its addresses.
  const target = records.find(r => r.type === CNAME && bare(r.name) === bare(host))?.data;
  if (target) return { reason: VERCEL_TARGET.test(target) ? null : `${host} is a CNAME to ${bare(target)}, which isn't Vercel's` };
  const addresses = records.filter(r => r.type === A).map(r => r.data);
  if (!addresses.length) return { reason: `${host} has no address in public DNS` };
  const apex = bare(host) === new URL(APEX_SITE_URL).host;
  if (apex && addresses.every(ip => ip === VERCEL_APEX_ADDRESS)) return { reason: null };
  const ranges = await cloudflareRanges();
  if (!ranges) return { reason: null, unread: "Cloudflare's list of its addresses couldn't be read" };
  const outside = addresses.filter(ip => !ranges.check(ip));
  return { reason: outside.length ? `${host} points to ${outside.join(', ')}, outside Cloudflare's ranges, ${apex ? "and that isn't Vercel's address" : 'with no CNAME to Vercel'}` : null };
}
