import { afterEach, describe, expect, it, vi } from 'vitest';
import { APEX_SITE_URL, SITE_URL } from '../../shared/rules/paths';
import { CLOUDFLARE_IPS_URL, DOH_RESOLVERS, SITE_DNS_CHECKS, siteDnsCheck, VERCEL_APEX_ADDRESS } from '../ops/siteDns';
import { oneIssueAction } from '../ops/oneIssue';
import { check, dnsFailures, uptimeLine, UPTIME_TARGETS } from '../ops/uptime-check';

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

// CIV-7421: the bare address has an address record on both hosts, and Vercel's is right only there.
describe("the bare address's DNS record", () => {
  afterEach(() => vi.unstubAllGlobals());
  const apex = new URL(APEX_SITE_URL).host;

  it("is right on Vercel's address and on Cloudflare's, so a move back raises nothing", async () => {
    for (const answer of [addresses(VERCEL_APEX_ADDRESS), proxied]) {
      world(answer);
      expect(await siteDnsCheck(apex)).toEqual({ reason: null });
    }
  });
  it('is down on any other address, alone or beside a right one', async () => {
    for (const answer of [addresses('93.184.216.34'), addresses(VERCEL_APEX_ADDRESS, '93.184.216.34')]) {
      world(answer);
      expect((await siteDnsCheck(apex)).reason).toContain("93.184.216.34, outside Cloudflare's ranges, and that isn't Vercel's address");
    }
  });
  it("www doesn't take the bare address's record", async () => {
    world(addresses(VERCEL_APEX_ADDRESS));
    expect((await siteDnsCheck(host)).reason).toContain('with no CNAME to Vercel');
  });
});

// CIV-7421: an unread record isn't a fault, but it isn't proof that a known fault is over either.
describe('an open DNS fault when the record can\'t be read', () => {
  const [www, bare] = SITE_DNS_CHECKS;
  const unread = { reason: null, unread: 'no DNS resolver answered' };

  it('stays open, and opens nothing where there was none', () => {
    const failures = dnsFailures([{ name: www.name, result: unread }, { name: bare.name, result: unread }], [www.name]);
    expect(failures.map(f => f.name)).toEqual([www.name]);
    expect(oneIssueAction(failures.map(f => f.name), [www.name])).toBe('none');
    expect(dnsFailures([{ name: www.name, result: unread }], [])).toEqual([]);
  });
  it('closes once the record is read as right', () => {
    expect(oneIssueAction(dnsFailures([{ name: www.name, result: { reason: null } }], [www.name]).map(f => f.name), [www.name])).toBe('close');
  });
});
