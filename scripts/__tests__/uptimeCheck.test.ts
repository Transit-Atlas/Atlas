import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest';
import { check, downMarker, downReason, healthReason, issueBody, markerNames, pageReason, sharePicture, uptimePointerFiles, uptimeLine, UPTIME_TARGETS } from '../ops/uptime-check';
import { oneIssueAction } from '../ops/oneIssue';
import { sharePreviewHtml } from '../../shared/sharePreview';

// CIV-3834: the 15-minute uptime check and its one GitHub issue.
describe('the uptime check', () => {
  it('checks the site and beta (each at its address and its Worker), the data bucket, the hosted MCP and atlas-live-read, one GET each', () => {
    expect(UPTIME_TARGETS.map(t => t.name)).toEqual(['Site', 'Site (Cloudflare Worker)', 'Beta site', 'Beta site (Cloudflare Worker)', 'Shared link preview', 'Shared link preview (Cloudflare Worker)', 'Data (release pointer)', 'Hosted MCP', 'Live read server (atlas-live-read)']);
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
  it('counts 2xx and Vercel\'s bot checkpoint as up, anything else as down', () => {
    expect(downReason(200, null)).toBeNull();
    expect(downReason(429, 'challenge')).toBeNull();
    expect(downReason(429, null)).toBe('HTTP 429');
    expect(downReason(403, 'challenge')).toBeNull(); // #2170: Cloudflare Bot Fight Mode on the data bucket
    expect(downReason(403, null)).toBe('HTTP 403');
    expect(downReason(502, null)).toBe('HTTP 502');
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
    expect(await check(target('pointer'))).toEqual({ reason: "the release's file atlas/releases/release-a/atlas.pmtiles: HTTP 404", challenged: false });
    answer(method => (method === 'HEAD' ? new Response(null) : new Response(pointer)));
    expect(await check(target('pointer'))).toEqual({ reason: null, challenged: false });
    answer(() => new Response('<title>Security Checkpoint</title>', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } }));
    expect(uptimeLine('Site', await check(target('page')))).toBe('not read: Site (a bot check answered)');
    answer(() => new Response('challenge', { status: 403, headers: { 'cf-mitigated': 'challenge' } }));
    expect(await check(target('pointer'))).toEqual({ reason: null, challenged: true });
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
      expect(await check(target('share'))).toEqual({ reason: null, challenged: false });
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
