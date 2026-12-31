import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest';
import { check, downMarker, healthReason, issueBody, markerNames, pageReason, readAnswer, sharePicture, uptimePointerFiles, uptimeLine, UPTIME_TARGETS } from '../ops/uptime-check';
import { oneIssueAction } from '../ops/oneIssue';
import { savedWorkerRoutes, type WorkerRoutes } from '../ops/workerRoutes';
import { sharePreviewHtml } from '../../shared/sharePreview';

// CIV-3834: the 15-minute uptime check and its one GitHub issue.
describe('the uptime check', () => {
  it('checks the site and beta (each at its address and its Worker), the data bucket, the hosted MCP and atlas-live-read, one GET each', () => {
    expect(UPTIME_TARGETS.map(t => t.name)).toEqual(['Site', 'Site (Cloudflare Worker)', 'Beta site', 'Beta site (Cloudflare Worker)', 'Bare address', 'Shared link preview', 'Shared link preview (Cloudflare Worker)', 'Data (release pointer)', 'Hosted MCP', 'Live read server (atlas-live-read)']);
  });
  it('both site Workers keep the workers.dev address the check asks (CIV-6012)', () => {
    for (const site of ['live', 'beta']) {
      const config = readFileSync(`workers/atlas-site-test/wrangler.${site}.jsonc`, 'utf8');
      expect(config, site).toMatch(/^\s*"workers_dev": true,$/m);
      expect(UPTIME_TARGETS.some(t => new URL(t.url).host.startsWith(`${/"name": "([^"]+)"/.exec(config)![1]}.`)), site).toBe(true);
    }
  });
  it('marks every request as Atlas\'s own visit, so no analytics counts it', () => {
    for (const t of UPTIME_TARGETS) expect(new URL(t.url).searchParams.get(INTERNAL_TEST_PARAM), t.name).toBe('1');
  });
  it('tells a good answer, each bot check and a fault apart by the header, not by a date', () => {
    const vercel = new Headers({ 'x-vercel-mitigated': 'challenge' });
    const cloudflare = new Headers({ 'cf-mitigated': 'challenge', server: 'cloudflare' });
    expect(readAnswer(200, new Headers())).toEqual({ reason: null });
    expect(readAnswer(429, vercel)).toEqual({ reason: null, botCheck: 'vercel' });
    expect(readAnswer(403, cloudflare)).toEqual({ reason: null, botCheck: 'cloudflare' });
    // Any other 403, 429 or 5xx is a fault, one that only half looks like Cloudflare's bot check included.
    expect(readAnswer(403, new Headers({ server: 'cloudflare' }))).toEqual({ reason: 'HTTP 403' });
    expect(readAnswer(403, new Headers({ 'cf-mitigated': 'challenge' }))).toEqual({ reason: 'HTTP 403' });
    expect(readAnswer(503, cloudflare)).toEqual({ reason: 'HTTP 503' });
    expect(readAnswer(429, new Headers())).toEqual({ reason: 'HTTP 429' });
    expect(readAnswer(502, new Headers())).toEqual({ reason: 'HTTP 502' });
  });
  it('keeps what was down in the issue body, in a fixed order', () => {
    expect(markerNames(`text\n${downMarker(['Site', 'Hosted MCP'])}`)).toEqual(['Hosted MCP', 'Site']);
    expect(markerNames('no marker')).toEqual([]);
  });
  it('opens one issue, updates it only when what is down changes, and closes it on recovery', () => {
    const body = issueBody([{ name: 'Hosted MCP', url: 'u', reason: 'HTTP 502' }]);
    const was = markerNames(body);
    expect(oneIssueAction([], null)).toBe('none');
    expect(oneIssueAction(['Hosted MCP'], null)).toBe('open');
    expect(oneIssueAction(['Hosted MCP'], was)).toBe('none');
    expect(oneIssueAction(['Site', 'Hosted MCP'], was)).toBe('update');
    expect(oneIssueAction([], was)).toBe('close');
  });
});

// CIV-7204: the answer is read, not only the status code.
describe('what a good answer holds', () => {
  afterEach(() => vi.unstubAllGlobals());
  const shell = '<head><script type="module" crossorigin src="/assets/index-abc.js"></script></head><body><div id="root"></div></body>';
  const pointer = JSON.stringify({ releaseId: 'release-a', agencyPrefix: 'atlas/releases/release-a/agencies', pmtilesKey: 'atlas/releases/release-a/atlas.pmtiles', overviewPmtilesKey: 'atlas/releases/release-a/atlas-overview.pmtiles' });
  const target = (kind: string) => UPTIME_TARGETS.find(t => t.kind === kind)!;
  const js = (body = 'app()', type = 'text/javascript; charset=utf-8') => new Response(body, { headers: { 'Content-Type': type } });
  const isScript = (url: string) => new URL(url).pathname.endsWith('.js');
  const answer = (make: (method: string) => Response) => vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => make(init?.method ?? 'GET'));

  it('wants the app shell, not a blank or an error page', () => {
    expect(pageReason(shell)).toBeNull();
    expect(pageReason('')).toBe('blank page');
    expect(pageReason('<h1>Application error</h1>')).toBe("the page is not Atlas's app");
    expect(pageReason('<div id="root"></div>')).toBe("the page is not Atlas's app");
  });
  it('wants ok: true from /health', () => {
    expect(healthReason('{"ok":true,"build":"x"}')).toBeNull();
    expect(healthReason('{"ok":false}')).toBe('/health does not say ok');
    expect(healthReason('<html>')).toBe('/health is not JSON');
  });
  it('wants a pointer that is JSON and names a release and its files', () => {
    expect(uptimePointerFiles(pointer)).toEqual({ keys: ['atlas/releases/release-a/atlas.pmtiles', 'atlas/releases/release-a/atlas-overview.pmtiles', 'atlas/releases/release-a/agencies/ttc.json'] });
    expect(uptimePointerFiles('{"releaseId": ')).toHaveProperty('reason');
    expect(uptimePointerFiles('{"releaseId":"does-not-exist"}')).toHaveProperty('reason');
  });
  it('counts a release without one of its files as down, and a bot challenge on the site or pointer as up', async () => {
    answer(method => (method === 'HEAD' ? new Response(null, { status: 404 }) : new Response(pointer)));
    expect(await check(target('pointer'))).toEqual({ reason: "the release's file atlas/releases/release-a/atlas.pmtiles: HTTP 404" });
    answer(method => (method === 'HEAD' ? new Response(null) : new Response(pointer)));
    expect(await check(target('pointer'))).toEqual({ reason: null });
    answer(() => new Response('<title>Security Checkpoint</title>', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } }));
    expect(uptimeLine('Site', await check(target('page')))).toBe('not read: Site (a bot check answered)');
  });
  // CIV-7680: from December 24 GitHub's machines met the bot check there on every run, so a broken pointer went unnoticed.
  it("reads the pointer from the bucket through the site's Worker where the bot check hides it, and is down when that is broken", async () => {
    const t = target('pointer'), asked: string[] = [];
    const challenge = () => new Response('challenge', { status: 403, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' } });
    const inBucket = async (own: () => Response, file: (key: string) => Response = () => new Response(null)) => {
      asked.length = 0;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        asked.push(url);
        if (new URL(url).host === new URL(t.url).host) return challenge();
        return init?.method === 'HEAD' ? file(new URL(url).pathname) : own();
      });
      return uptimeLine('Pointer', await check(t));
    };
    const { keys } = uptimePointerFiles(pointer) as { keys: string[] };
    expect(await inBucket(() => new Response(pointer))).toBe('up   Pointer (a bot check answered; the bucket itself has the pointer and the files it names)');
    expect(asked.map(u => new URL(u).pathname)).toEqual([new URL(t.url).pathname, `/atlas-data${new URL(t.url).pathname}`, ...keys.map(k => `/atlas-data/${k}`)]); // Four storage reads a run.
    for (const key of keys) {
      const missing = await inBucket(() => new Response(pointer), path => new Response(null, { status: path.endsWith(key) ? 404 : 200 }));
      expect(missing).toBe(`DOWN Pointer: a bot check answered, and the bucket, read through the site's Worker, says: the release's file ${key}: HTTP 404`);
    }
    expect(await inBucket(() => new Response(pointer), challenge)).toMatch(/^DOWN Pointer: .*a bot check too$/);
    expect(await inBucket(() => new Response('{"releaseId": '))).toMatch(/^DOWN Pointer: .*not valid JSON$/);
    expect(await inBucket(() => new Response('{"releaseId":"release-a"}'))).toMatch(/^DOWN Pointer: .*does not name a release and its files$/);
    expect(await inBucket(() => new Response('', { status: 404 }))).toMatch(/^DOWN Pointer: .*HTTP 404$/);
    expect(await inBucket(challenge)).toMatch(/^DOWN Pointer: .*a bot check too$/);
  });
  // CIV-7195: a page whose script doesn't load shows blank, with its tag in place.
  describe("the page's main script", () => {
    const serve = (script: () => Response) => {
      const asked: string[] = [];
      vi.stubGlobal('fetch', async (url: string) => (asked.push(url), isScript(url) ? script() : new Response(shell)));
      return asked;
    };
    const own = UPTIME_TARGETS.find(t => t.name === 'Site (Cloudflare Worker)')!;
    const line = async () => uptimeLine('Site', await check(own));

    it('is up when it loads, asked at the address under check and marked as our own visit', async () => {
      const asked = serve(() => js());
      expect(await check(own)).toEqual({ reason: null });
      expect(asked[1]).toBe(`${new URL(own.url).origin}/assets/index-abc.js?${INTERNAL_TEST_PARAM}=1`);
    });
    it('is down when it is missing, answers with a page, is empty or is not a 200', async () => {
      serve(() => new Response('not found', { status: 404 }));
      expect(await line()).toBe("DOWN Site: the page's main script: HTTP 404");
      serve(() => js('<!doctype html>', 'text/html; charset=utf-8'));
      expect(await line()).toBe("DOWN Site: the page's main script: not JavaScript (text/html; charset=utf-8)");
      serve(() => js(''));
      expect(await line()).toBe("DOWN Site: the page's main script: empty");
      serve(() => new Response(null, { status: 204 }));
      expect(await line()).toBe("DOWN Site: the page's main script: HTTP 204");
    });
    it('says not read, and raises nothing, when a bot check answers for it', async () => {
      serve(() => new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' } }));
      expect(await line()).toBe("not read: Site's main script (a bot check answered; the page was read)");
    });
  });
  it('reads a 200 blank page as down', async () => {
    answer(() => new Response(''));
    expect(uptimeLine('Site', await check(target('page')))).toBe('DOWN Site: blank page');
  });

  // CIV-7228: both functions behind a shared link's preview answered 500 on Vercel for weeks.
  describe('a shared map link, read as a preview bot does', () => {
    const preview = (html: string, picture: () => Response) => vi.stubGlobal('fetch', async (url: string) => (new URL(url).pathname === '/api/share-image' ? picture() : new Response(html)));
    const html = sharePreviewHtml({ search: '?lat=43.65&lon=-79.38', mode: 'public' });
    const png = () => new Response('png', { headers: { 'Content-Type': 'image/png' } });
    const reason = async () => (await check(target('share'))).reason;

    it('is up when the preview names its title, text and picture and the picture is drawn', async () => {
      expect(sharePicture(html)).toEqual({ path: '/api/share-image?lat=43.650&lon=-79.380' });
      preview(html, png);
      expect(await check(target('share'))).toEqual({ reason: null });
    });
    it('is down when either function fails, as on Vercel', async () => {
      preview(html, () => new Response('FUNCTION_INVOCATION_FAILED', { status: 500 }));
      expect(await reason()).toBe('the picture: HTTP 500');
      answer(() => new Response('FUNCTION_INVOCATION_FAILED', { status: 500 }));
      expect(await reason()).toBe('the preview: HTTP 500');
    });
    it("is down on the city's ready-made picture, an empty one, or the app's own page", async () => {
      preview(html, () => new Response('jpg', { headers: { 'Content-Type': 'image/jpeg' } }));
      expect(await reason()).toContain("isn't the drawn map");
      preview(html, () => new Response('', { headers: { 'Content-Type': 'image/png' } }));
      expect(await reason()).toBe('the picture is empty');
      preview(html.replaceAll(/api.share-image[^"]*/g, 'assets/share/toronto.jpg'), png);
      expect(await reason()).toContain("the shared spot's own picture");
      preview('<title>Atlas</title>', png);
      expect(await reason()).toBe('the preview has no title');
    });
    it('says not read when a bot check answers', async () => {
      answer(() => new Response('', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } }));
      expect(uptimeLine('Shared link preview', await check(target('share')))).toBe('not read: Shared link preview (a bot check answered)');
    });
  });
});

// CIV-7252: once www is on Cloudflare, its bot check answers GitHub's machines whether or not the site behind it is up.
describe("behind Cloudflare's bot check", () => {
  afterEach(() => vi.unstubAllGlobals());
  const shell = '<head><script type="module" crossorigin src="/assets/index-abc.js"></script></head><body><div id="root"></div></body>';
  const site = UPTIME_TARGETS.find(t => t.name === 'Site')!;
  const wwwHost = new URL(site.url).host;
  const worker = new URL(site.workerOrigin!).host.split('.')[0]!;
  const botCheck = () => new Response('Just a moment', { status: 403, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' } });
  const script = () => new Response('app()', { headers: { 'Content-Type': 'text/javascript' } });
  // A Worker or page that serves the shell serves its script too.
  const world = (www: () => Response, own: () => Response) => vi.stubGlobal('fetch', async (url: string) => {
    const page = new URL(url).host === wwwHost ? www() : own();
    return new URL(url).pathname.endsWith('.js') && page.ok ? script() : page;
  });
  const leadsTo = (to: string | undefined, routesSeen = true): WorkerRoutes => ({ readAt: '2026-12-26T10:10:00.000Z', byHost: to === undefined ? {} : { [wwwHost]: to }, routesSeen });

  it('is up when all three hold: the challenge, the Worker\'s real page, and the route to that Worker', async () => {
    world(botCheck, () => new Response(shell));
    const result = await check(site, leadsTo(worker));
    expect(result).toEqual({ reason: null, botCheck: 'cloudflare', shown: true });
    expect(uptimeLine('Site', result)).toMatch(/^up   Site \(a bot check answered/);
  });
  it("1. is down on a 403 that isn't the bot check, or a certificate that isn't valid", async () => {
    world(() => new Response('', { status: 403, headers: { server: 'cloudflare' } }), () => new Response(shell));
    expect((await check(site, leadsTo(worker))).reason).toBe('HTTP 403');
    world(() => { throw new Error('certificate has expired'); }, () => new Response(shell));
    expect((await check(site, leadsTo(worker))).reason).toBe('certificate has expired');
  });
  it("2. is down when the Worker's own address is blank, fails, or is behind a bot check too", async () => {
    for (const [own, says] of [[() => new Response(''), 'blank page'], [() => new Response('', { status: 500 }), 'HTTP 500'], [botCheck, 'a bot check too']] as const) {
      world(botCheck, own);
      expect((await check(site, leadsTo(worker))).reason).toContain(says);
    }
  });
  it('3. is down when the address leads to another Worker, has none, or the list came without routes', async () => {
    world(botCheck, () => new Response(shell));
    expect((await check(site, leadsTo('atlas-site-test'))).reason).toContain('leads to the Worker atlas-site-test');
    expect((await check(site, leadsTo(undefined))).reason).toContain('leads to no Worker');
    expect((await check(site, leadsTo(undefined, false))).reason).toContain("couldn't be read");
  });
  it('beta, on a custom domain, stays up when the list came without routes', async () => {
    const beta = UPTIME_TARGETS.find(t => t.name === 'Beta site')!;
    const host = new URL(beta.url).host;
    vi.stubGlobal('fetch', async (url: string) => (new URL(url).host === host ? botCheck() : new URL(url).pathname.endsWith('.js') ? script() : new Response(shell)));
    const list: WorkerRoutes = { readAt: '2026-12-26T10:10:00.000Z', byHost: { [host]: new URL(beta.workerOrigin!).host.split('.')[0]! }, routesSeen: false };
    expect(await check(beta, list)).toEqual({ reason: null, botCheck: 'cloudflare', shown: true });
  });
  it("on Vercel, its own bot check raises no alarm, whatever the list says", async () => {
    world(() => new Response('', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } }), () => new Response('', { status: 500 }));
    for (const list of [{ reason: 'missing' }, leadsTo(undefined, false), leadsTo(undefined)]) expect(await check(site, list)).toEqual({ reason: null, botCheck: 'vercel' });
  });
  it('reads the page itself when nothing hides it', async () => {
    world(() => new Response(shell), () => new Response('', { status: 500 }));
    expect(uptimeLine('Site', await check(site, leadsTo(undefined)))).toBe('up   Site');
  });
  it('is down on a bot check at an address that has none, such as a workers.dev one', async () => {
    vi.stubGlobal('fetch', async () => botCheck());
    expect((await check(UPTIME_TARGETS.find(t => t.name === 'Site (Cloudflare Worker)')!)).reason).toContain('where there should be none');
  });
  it('every address on our own domain but the data bucket names the Worker it leads to', () => {
    for (const t of UPTIME_TARGETS) expect(Boolean(t.workerOrigin), t.name).toBe(/(^|\.)transitatlas\.fyi$/.test(new URL(t.url).host) && t.kind !== 'pointer');
  });

  it("stays up when the Worker's own page is read and only its script is hidden, and says the script wasn't read", async () => {
    vi.stubGlobal('fetch', async (url: string) => (new URL(url).host === wwwHost || new URL(url).pathname.endsWith('.js') ? botCheck() : new Response(shell)));
    expect(uptimeLine('Site', await check(site, leadsTo(worker)))).toContain('its script not read');
    expect((await check(site, leadsTo('atlas-site-test'))).reason).toContain('leads to the Worker atlas-site-test');
  });
  it('is down when the list of where each address leads is missing', async () => {
    world(botCheck, () => new Response(shell));
    expect((await check(site, savedWorkerRoutes(undefined, 0))).reason).toBe("a bot check answered, and the daily deploy's list of where each address leads is missing");
  });
  it('the check holds no Cloudflare token', () => {
    expect(readFileSync('.github/workflows/uptime-check.yml', 'utf8')).not.toMatch(/secrets\.CLOUDFLARE/);
  });
});
