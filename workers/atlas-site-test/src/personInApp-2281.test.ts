import { describe, expect, it } from 'vitest';
import worker, { isPersonsBrowser } from './index';
import { SITE_URL } from '../../../shared/rules/paths';

// Atlas-Internal #2281: a browser named after an app stopped on the preview page made for robots, a bare link.
const assets = { fetch: async (r: Request) => (new URL(r.url).pathname === '/app.html' ? new Response('the app') : new Response('no', { status: 404 })) };
const env = { ASSETS: assets, ATLAS_DATA: { get: async () => null }, SITE_ROLE: 'live' } as unknown as Parameters<typeof worker.fetch>[1];
const open = async (path: string, userAgent: string) => (await worker.fetch(new Request(`${SITE_URL}${path}`, { headers: { 'User-Agent': userAgent } }), env)).text();
const LINKS = ['/?lat=43.65&lon=-79.38&z=13', '/?area=toronto'];
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const ROBOTS = [
  // iMessage's preview, as Vercel's log shows it.
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
  'WhatsApp/2.24.10.78 A', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)', 'http.rb/5.2.0 (Mastodon/4.3.0; +https://mastodon.social/)', 'Mozilla/5.0 (compatible; Pinterestbot/1.0)',
  'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5', 'LinkedInBot/1.0 (compatible; Mozilla/5.0)', 'TelegramBot (like TwitterBot)',
];

describe('a shared link opened inside an app (#2281)', () => {
  it('gives every preview robot the same preview as before', async () => {
    for (const path of LINKS) {
      // The plainest robot's answer: a page with a preview picture, never the app.
      const want = await open(path, 'Twitterbot/1.0');
      expect(want).toContain('og:image');
      for (const robot of ROBOTS) expect(await open(path, robot), robot).toBe(want);
    }
  });

  it("gives a person the map, with an app's name in the browser name or without", async () => {
    for (const path of LINKS) for (const name of [IPHONE, `${IPHONE} WhatsApp/2.24.10`, `${IPHONE} Bluesky/1.95`, `${IPHONE} Mastodon`]) expect(await open(path, name), name).toBe('the app');
  });

  it('tells a robot from a person by the browser name', () => {
    for (const robot of ROBOTS) expect(isPersonsBrowser(robot), robot).toBe(false);
    expect(isPersonsBrowser(`${IPHONE} WhatsApp/2.24.10`)).toBe(true);
    expect(isPersonsBrowser('')).toBe(false);
  });
});
