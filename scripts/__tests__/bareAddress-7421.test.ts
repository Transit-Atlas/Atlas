import { afterEach, describe, expect, it, vi } from 'vitest';
import { APEX_SITE_URL, SITE_LIVE_WORKER_ORIGIN, SITE_URL } from '../../shared/rules/paths';
import { check, uptimeLine, UPTIME_TARGETS } from '../ops/uptime-check';
import type { WorkerRoutes } from '../ops/workerRoutes';

/** CIV-7421: nothing noticed if transitatlas.fyi, without the www, stopped sending visitors to www. */
describe('the bare address sends visitors to the same page on www', () => {
  afterEach(() => vi.unstubAllGlobals());
  const bare = UPTIME_TARGETS.find(t => t.name === 'Bare address')!;
  const host = new URL(APEX_SITE_URL).host;
  const { pathname, search } = new URL(bare.url);
  const samePage = `${SITE_URL}${pathname}${search}`;
  const shell = '<head><script type="module" crossorigin src="/assets/index-abc.js"></script></head><body><div id="root"></div></body>';
  const page = (url: string) => (new URL(url).pathname.endsWith('.js') ? new Response('app()', { headers: { 'Content-Type': 'text/javascript' } }) : new Response(shell));
  const sends = (status: number, location?: string) => new Response(null, { status, headers: location ? { location } : {} });
  const cloudflare = () => new Response('Just a moment', { status: 403, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' } });
  const vercel = () => new Response('', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } });
  /** The bare address's answer; every other address gives Atlas's page, as following the redirect would. */
  const world = (answer: () => Response, own: (url: string) => Response = page) => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (new URL(url).host !== host) return own(url);
      const res = answer();
      return res.status >= 300 && res.status < 400 && init?.redirect !== 'manual' ? page(url) : res;
    });
  };
  const worker = new URL(SITE_LIVE_WORKER_ORIGIN).host.split('.')[0]!;
  const leadsTo = (to?: string): WorkerRoutes => ({ readAt: '2026-12-27T10:10:00.000Z', byHost: to ? { [host]: to } : {}, routesSeen: true });

  it('is up on a permanent redirect to the same path and query', async () => {
    for (const status of [301, 308]) {
      world(() => sends(status, samePage));
      expect(uptimeLine(bare.name, await check(bare, leadsTo()))).toBe('up   Bare address');
    }
  });
  it("is down when it gives a page of its own, even Atlas's", async () => {
    world(() => new Response(shell));
    expect((await check(bare, leadsTo())).reason).toContain('a page of its own');
  });
  it('is down when it sends visitors elsewhere, drops the path or query, names nowhere, or is temporary', async () => {
    for (const to of ['https://example.com/about', `${SITE_URL}/`, `${SITE_URL}${pathname}`, bare.url, undefined]) {
      world(() => sends(308, to));
      expect((await check(bare, leadsTo())).reason, to).toMatch(/^it sends visitors to /);
    }
    world(() => sends(307, samePage));
    expect((await check(bare, leadsTo())).reason).toContain('HTTP 307');
  });
  it('is down on an error, or a 429 that is not the bot check', async () => {
    for (const status of [429, 500, 522]) {
      world(() => new Response('', { status }));
      expect((await check(bare, leadsTo())).reason).toBe(`HTTP ${status}`);
    }
  });
  it("raises nothing on Vercel's bot check, and says the address wasn't read", async () => {
    world(vercel);
    expect(uptimeLine(bare.name, await check(bare, leadsTo()))).toBe('not read: Bare address (a bot check answered)');
  });
  it("behind Cloudflare's bot check, says the redirect wasn't read when the address leads to the right Worker", async () => {
    world(cloudflare);
    expect(uptimeLine(bare.name, await check(bare, leadsTo(worker)))).toMatch(/^not read: Bare address's redirect/);
  });
  it("behind Cloudflare's bot check, is down when it leads to another Worker or none, or the Worker fails", async () => {
    world(cloudflare);
    expect((await check(bare, leadsTo('atlas-site-test'))).reason).toContain('leads to the Worker atlas-site-test');
    expect((await check(bare, leadsTo())).reason).toContain('leads to no Worker');
    world(cloudflare, () => new Response('', { status: 500 }));
    expect((await check(bare, leadsTo(worker))).reason).toContain('HTTP 500');
  });
});
