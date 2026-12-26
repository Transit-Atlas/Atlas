import { describe, expect, it } from 'vitest';
import { LIVE_CLOUD_ORIGIN } from '../../shared/liveCloud.ts';
import { APEX_SITE_URL, SITE_LIVE_WORKER_ORIGIN, SITE_URL } from '../../shared/rules/paths.ts';
import { DEPLOYED_ADDRESSES, deployedLine, deployedLines } from '../ops/deployed-commits.ts';
import type { WorkerRoutes } from '../ops/workerRoutes.ts';

// CIV-7579: after a deploy the log says what each address runs from what was read there. A bot check's answer, an error or an
// answer with no commit is never a match.
const NEW = 'a'.repeat(40), OLD = 'b'.repeat(40);
const www = DEPLOYED_ADDRESSES[0]!, bare = DEPLOYED_ADDRESSES[1]!, live = DEPLOYED_ADDRESSES[4]!;
const routes: WorkerRoutes = { readAt: '2026-12-26T16:37:40Z', routesSeen: true, byHost: { 'www.transitatlas.fyi': 'atlas-site-live', 'transitatlas.fyi': 'atlas-site-live' } };

const says = (commit: string) => () => Response.json({ buildId: commit, build: commit });
const botCheck = () => new Response('Just a moment...', { status: 403, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' } });
const sendsTo = (to: string) => () => new Response(null, { status: 308, headers: { location: to } });
/** Answers by origin; an origin that isn't listed fails, as a dead address does. */
const web = (answers: Record<string, () => Response>) => async (url: string) => {
  const answer = answers[new URL(url).origin];
  if (!answer) throw new Error('fetch failed');
  return answer();
};

describe('what each address runs after a deploy (CIV-7579)', () => {
  it('names the five addresses', () => {
    expect(DEPLOYED_ADDRESSES.map(a => a.name)).toEqual(['www', 'The bare address', 'Beta', 'The hosted MCP', 'atlas-live-read']);
    expect(live.origin).toBe(LIVE_CLOUD_ORIGIN); // the address the app reads Live from
  });

  it('www on the new commit is said plainly', async () => {
    expect(await deployedLine(www, NEW, routes, web({ [SITE_URL]: says(NEW) }))).toEqual({ text: `www runs ${NEW}.`, warn: false });
  });

  it('www left on the old commit is a warning that names both', async () => {
    expect(await deployedLine(www, NEW, routes, web({ [SITE_URL]: says(OLD) }))).toEqual({ text: `www runs ${OLD}, not ${NEW}.`, warn: true });
  });

  it("a bot check is said, with the Worker's own answer and where the address leads, and no claim that www was read", async () => {
    const line = await deployedLine(www, NEW, routes, web({ [SITE_URL]: botCheck, [SITE_LIVE_WORKER_ORIGIN]: says(NEW) }));
    expect(line).toEqual({
      text: `www couldn't be asked: Cloudflare's bot check answered. Its Worker atlas-site-live, at its own address, runs ${NEW}, and Cloudflare's list says www.transitatlas.fyi leads to it.`,
      warn: false,
    });
    expect(line.text).not.toContain('www runs');
  });

  it.each([
    ['its Worker is on the old commit', says(OLD), routes, `runs ${OLD}, not ${NEW}`],
    ['its Worker is hidden too', botCheck, routes, "couldn't be asked either"],
    ['the address leads to another Worker', says(NEW), { ...routes, byHost: { 'www.transitatlas.fyi': 'atlas-site-test' } }, 'leads to atlas-site-test, not atlas-site-live'],
    ['the list leaves the address out', says(NEW), { ...routes, byHost: {} }, "doesn't show where www.transitatlas.fyi leads"],
    ['there is no list', says(NEW), { reason: 'the list is missing' }, "isn't known: the list is missing"],
  ])('behind a bot check it warns when %s', async (_, worker, list, words) => {
    const line = await deployedLine(www, NEW, list, web({ [SITE_URL]: botCheck, [SITE_LIVE_WORKER_ORIGIN]: worker }));
    expect(line.warn).toBe(true);
    expect(line.text).toContain(words);
  });

  it.each([
    ['an error', () => new Response('no', { status: 503 }), 'HTTP 503'],
    ['a page instead of a commit', () => new Response('<html></html>'), 'the answer names no commit'],
    ['an empty commit', says(''), 'the answer names no commit'],
  ])('%s is a warning, never a match', async (_, answer, why) => {
    expect(await deployedLine(live, NEW, routes, web({ [live.origin]: answer }))).toEqual({ text: `atlas-live-read couldn't be asked: ${why}.`, warn: true });
  });

  it('a dead address is a warning', async () => {
    expect(await deployedLine(live, NEW, routes, web({}))).toEqual({ text: "atlas-live-read couldn't be asked: fetch failed.", warn: true });
  });

  it('the bare address only sends visitors on, and warns when it sends them elsewhere or stops', async () => {
    const line = (answer: () => Response) => deployedLine(bare, NEW, routes, web({ [APEX_SITE_URL]: answer }));
    expect(await line(sendsTo(`${SITE_URL}/api/version`))).toEqual({ text: `The bare address sends visitors to ${SITE_URL}.`, warn: false });
    expect((await line(sendsTo('https://example.com/'))).warn).toBe(true);
    expect((await line(says(NEW))).warn).toBe(true);
  });

  it('asks again only where the first answer was a warning', async () => {
    const asked: string[] = [];
    let first = true;
    const lines = await deployedLines(NEW, routes, async url => {
      const { origin } = new URL(url);
      asked.push(origin);
      if (origin === APEX_SITE_URL) return sendsTo(SITE_URL)();
      if (origin === SITE_URL && first) { first = false; return says(OLD)(); }
      return says(NEW)();
    }, 0);
    expect(lines.filter(l => l.warn)).toEqual([]);
    expect(asked.filter(o => o === SITE_URL)).toHaveLength(2);
    expect(asked).toHaveLength(6);
  });
});
