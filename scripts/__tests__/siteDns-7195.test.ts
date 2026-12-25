import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_URL } from '../../shared/rules/paths';
import { CLOUDFLARE_IPS_URL, DOH_RESOLVERS, siteDnsCheck } from '../ops/siteDns';
import { check, uptimeLine, UPTIME_TARGETS } from '../ops/uptime-check';

// CIV-7195: a bot check answers at www whatever is behind it, so www's record is read from public DNS.
const host = new URL(SITE_URL).host;
const cname = (data: string) => ({ Status: 0, Answer: [{ name: host, type: 5, data }, { name: data, type: 1, data: '216.150.1.65' }] });
const addresses = (...ips: string[]) => ({ Status: 0, Answer: ips.map(data => ({ name: host, type: 1, data })) });
const vercel = cname('e6d8b08cb423ac43.vercel-dns-017.com.');
const proxied = addresses('172.64.80.1', '104.16.0.1');
const ranges = { success: true, result: { ipv4_cidrs: ['172.64.0.0/13', '104.16.0.0/13'] } };

type Reply = object | 'no answer' | 'error';
/** Each resolver's answer in turn, Cloudflare's list, and the bot check for any page. */
function world(first: Reply, second: Reply = first, list: Reply = ranges): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const reply = url === CLOUDFLARE_IPS_URL ? list : url.startsWith(DOH_RESOLVERS[0]) ? first : url.startsWith(DOH_RESOLVERS[1]) ? second : null;
    if (reply === null) return new Response('Just a moment', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } });
    if (reply === 'no answer') throw new Error('The operation was aborted due to timeout');
    return reply === 'error' ? new Response('', { status: 500 }) : new Response(JSON.stringify(reply));
  });
  return asked;
}

describe("www's DNS record", () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is right on Vercel and on Cloudflare, so a switch partway through raises nothing', async () => {
    for (const answer of [vercel, cname('cname.vercel-dns.com.'), proxied, vercel]) {
      world(answer);
      expect(await siteDnsCheck(host)).toEqual({ reason: null });
    }
  });
  it('is down when the record points elsewhere, even while a bot check answers the page', async () => {
    const site = UPTIME_TARGETS.find(t => t.name === 'Site')!;
    world(addresses('93.184.216.34'));
    expect(uptimeLine('Site', await check(site))).toBe('not read: Site (a bot check answered)');
    expect((await siteDnsCheck(host)).reason).toContain("points to 93.184.216.34, outside Cloudflare's ranges");
    world(cname('example.github.io.'));
    expect((await siteDnsCheck(host)).reason).toContain("a CNAME to example.github.io, which isn't Vercel's");
    world(cname('vercel-dns.com.example.net.'));
    expect((await siteDnsCheck(host)).reason).toContain("isn't Vercel's");
    world(addresses('172.64.80.1', '93.184.216.34'));
    expect((await siteDnsCheck(host)).reason).toContain('93.184.216.34');
  });
  it('is down when the record is gone', async () => {
    for (const answer of [{ Status: 3 }, { Status: 0 }]) {
      world(answer);
      expect((await siteDnsCheck(host)).reason).toBe(`${host} has no address in public DNS`);
    }
  });
  it('asks the second resolver when the first gives nothing usable', async () => {
    for (const first of ['no answer', 'error', { Status: 2 }] as const) {
      world(first, proxied);
      expect(await siteDnsCheck(host)).toEqual({ reason: null });
    }
    const asked = world(vercel);
    await siteDnsCheck(host);
    expect(asked).toHaveLength(1);
  });
  it('raises nothing when no resolver, or no list of ranges, answers', async () => {
    world('no answer');
    const none = await siteDnsCheck(host);
    expect(uptimeLine('www DNS record', none, none.unread)).toBe('not read: www DNS record (no DNS resolver answered)');
    for (const list of ['no answer', 'error', {}] as const) {
      world(proxied, proxied, list);
      expect(await siteDnsCheck(host)).toMatchObject({ reason: null, unread: expect.stringContaining('list') });
    }
  });
});
