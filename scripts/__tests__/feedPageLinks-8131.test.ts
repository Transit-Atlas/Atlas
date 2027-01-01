// CIV-8131: an agency's page that links a different timetable file is flagged once; a site that refuses us is never read.
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { feedPageLinksBody, listedLinks, listNow } from '../audit/check-feed-page-links';
import { checkPage, makeReader, timetableLinks, type Watched } from '../audit/feed-page-links/check';
import { CHECK_NAME, robotsRefusal } from '../audit/feed-page-links/robots';
import { ALARM_MARKER, oneIssueAction } from '../ops/oneIssue';

const SITE = 'https://bus.example.com', PAGE = `${SITE}/developers/`, OURS = `${SITE}/2026/spring.zip`, NEWER = `${SITE}/2026/fall.zip`, TODAY = '20270101';
const AGENCY: Watched = { slug: 'example', page: PAGE, feedUrl: OURS };

async function gtfs(start: string, end: string, route = 'r1'): Promise<Buffer> {
  const zip = new JSZip(), date = new Date('2026-09-01T00:00:00Z');
  zip.file('routes.txt', `route_id\n${route}`, { date });
  zip.file('stops.txt', 'stop_id\na', { date });
  zip.file('trips.txt', `route_id,service_id,trip_id\n${route},all,t`, { date });
  zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nall,1,1,1,1,1,1,1,${start},${end}`, { date });
  return zip.generateAsync({ type: 'nodebuffer' });
}
const page = (...links: string[]) => links.map(l => `<p><a class="x" href="${l}">GTFS</a></p>`).join('');

/** A stand-in web: an address not in it answers 404. Keeps every address asked for, and under what name. */
function web(files: Record<string, string | Buffer | number | { to: string }>) {
  const asked: string[] = [], names = new Set<string>();
  const read = makeReader(async (url, init) => {
    asked.push(url);
    names.add(String(new Headers(init?.headers).get('user-agent')));
    const f = files[url];
    if (f === undefined) return new Response('', { status: 404 });
    if (typeof f === 'number') return new Response('', { status: f });
    if (typeof f === 'object' && 'to' in f) return new Response('', { status: 302, headers: { location: f.to } });
    return new Response(new Uint8Array(Buffer.from(f as Buffer)), { status: 200 });
  });
  return { asked, names, check: (a: Partial<Watched> = {}) => checkPage({ ...AGENCY, ...a }, read, TODAY) };
}

describe('robots.txt', () => {
  it('a file that blocks Claude by name refuses us, whatever page it blocks', () => {
    expect(robotsRefusal('User-agent: *\nDisallow:\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /private', PAGE)).toMatch(/blocks Claude/);
    expect(robotsRefusal('User-agent: anthropic-ai\nDisallow: /', PAGE)).toMatch(/blocks Claude/);
    expect(robotsRefusal('User-agent: ClaudeBot\nDisallow:', PAGE)).toBeNull();
  });
  it('the longest rule that fits decides, and only the rules for everyone or for us count', () => {
    expect(robotsRefusal('User-agent: *\nDisallow: /developers', PAGE)).toMatch(/does not allow/);
    expect(robotsRefusal('User-agent: *\nDisallow: /\nAllow: /developers/', PAGE)).toBeNull();
    expect(robotsRefusal('User-agent: *\nDisallow: /*.zip$', NEWER)).toMatch(/does not allow/);
    expect(robotsRefusal('User-agent: *\nDisallow: /*.zip$', PAGE)).toBeNull();
    expect(robotsRefusal('User-agent: GPTBot\nDisallow: /', PAGE)).toBeNull();
    expect(robotsRefusal(`User-agent: *\nDisallow:\nUser-agent: ${CHECK_NAME}\nDisallow: /`, PAGE)).toMatch(/does not allow/);
  });
});

describe('a site that refuses us', () => {
  it('is listed as one we can\'t check, and nothing else on it is asked for', async () => {
    for (const no of ['User-agent: ClaudeBot\nDisallow: /', 403, 503]) {
      const w = web({ [`${SITE}/robots.txt`]: no, [PAGE]: page(NEWER) });
      const r = await w.check();
      expect(r.links).toEqual([]);
      expect(r.unread).toHaveLength(1);
      expect(w.asked).toEqual([`${SITE}/robots.txt`]);
    }
  });
  it('a 403 or a bot check on the page ends it there: one try, one name', async () => {
    for (const no of [403, 429, '<html><title>Just a moment...</title></html>']) {
      const w = web({ [PAGE]: no });
      expect((await w.check()).unread).toHaveLength(1);
      expect(w.asked).toEqual([`${SITE}/robots.txt`, PAGE]);
      expect([...w.names]).toEqual([CHECK_NAME]);
    }
  });
  it('a redirect to another site asks that site\'s robots.txt first', async () => {
    const w = web({ [PAGE]: { to: 'https://files.example.org/gtfs' }, 'https://files.example.org/robots.txt': 'User-agent: *\nDisallow: /', 'https://files.example.org/gtfs': page(NEWER) });
    expect((await w.check()).unread[0].why).toMatch(/does not allow/);
    expect(w.asked).not.toContain('https://files.example.org/gtfs');
  });
});

describe('what an agency\'s page links', () => {
  it('a newer file at a new address is flagged, even when ours claims to run for years (Saginaw)', async () => {
    const r = await web({ [PAGE]: page('/2026/fall.zip'), [OURS]: await gtfs('20250401', '20351231'), [NEWER]: await gtfs('20261005', '20271231', 'r2') }).check();
    expect(r.links).toEqual([expect.objectContaining({ slug: 'example', link: NEWER, ours: OURS, why: 'runs 20261005 to 20271231; ours runs 20250401 to 20351231' })]);
  });
  it('the file we read is enough: no file is downloaded', async () => {
    const w = web({ [PAGE]: page(OURS) });
    expect((await w.check()).links).toEqual([]);
    expect(w.asked).toEqual([`${SITE}/robots.txt`, PAGE]);
  });
  it('the same contents at another address isn\'t new (STTR, Gold Coast)', async () => {
    const same = await gtfs('20261005', '20271231');
    const r = await web({ [PAGE]: page(`${SITE}/gtfs/`), [`${SITE}/gtfs/`]: { to: NEWER }, [NEWER]: same, [OURS]: same }).check({ alsoReads: `${SITE}/gtfs` });
    expect(r).toMatchObject({ links: [], unread: [] });
    expect(r.notes[0]).toMatch(/same file/);
  });
  it('an earlier, ended, settled or timetable-less file isn\'t new', async () => {
    const other = await new JSZip().file('stops.shp', 'x').generateAsync({ type: 'nodebuffer' });
    const r = await web({
      [PAGE]: page(OURS, `${SITE}/early.zip`, `${SITE}/ended.zip`, `${SITE}/settled.zip`, `${SITE}/map.zip`), [OURS]: await gtfs('20260801', '20270601'),
      [`${SITE}/early.zip`]: await gtfs('20260101', '20270201'), [`${SITE}/ended.zip`]: await gtfs('20261001', '20261230'), [`${SITE}/map.zip`]: other,
    }).check({ settled: { [`${SITE}/settled.zip`]: 'not wanted' } });
    expect(r).toMatchObject({ links: [], unread: [] });
    expect(r.notes).toHaveLength(5);
  });
  it('our address gone while the page links another is flagged', async () => {
    expect((await web({ [PAGE]: page(NEWER), [NEWER]: await gtfs('20261005', '20271231') }).check()).links[0].why).toMatch(/ours couldn't be read \(it answered with HTTP 404\)/);
  });
  it('a page that no longer links a file is said, not passed over', async () => {
    expect((await web({ [PAGE]: '<a href="/about">About</a>' }).check()).unread[0].why).toMatch(/no longer links/);
  });
  it('reads links written with either quote, an encoded "&" and a "#"', () => {
    expect(timetableLinks(`<a href='/a.zip#x'>a</a><A class=b HREF="/b.ZIP?x=1&amp;y=2">b</A><a href="/c.pdf">c</a>`, PAGE)).toEqual([`${SITE}/a.zip`, `${SITE}/b.ZIP?x=1&y=2`]);
  });
});

describe('the one issue', () => {
  const link = { slug: 'example', page: PAGE, link: NEWER, ours: OURS, why: 'runs later' };
  const found = { links: [link], unread: [], notes: [] }, none = { links: [], unread: [], notes: [] };
  it('the same link isn\'t flagged twice, and the issue closes once it is gone', () => {
    const listed = listNow([found], []), body = feedPageLinksBody([link], listed, [], 'run');
    expect(listedLinks(body)).toEqual(listed);
    expect(body).toMatch(ALARM_MARKER);
    expect(oneIssueAction(listed, null)).toBe('open');
    expect(oneIssueAction(listNow([found], listedLinks(body)), listedLinks(body))).toBe('none');
    expect(oneIssueAction(listNow([none], listedLinks(body)), listedLinks(body))).toBe('close');
  });
  it('a day we can\'t read the site keeps the line, and a refusal alone opens nothing', () => {
    const unread = { links: [], unread: [{ slug: 'example', url: PAGE, why: 'HTTP 503' }], notes: [] };
    expect(listNow([unread], [`example ${NEWER}`])).toEqual([`example ${NEWER}`]);
    expect(feedPageLinksBody([], [`example ${NEWER}`], unread.unread, 'run')).toMatch(/listed earlier; not read today/);
    expect(oneIssueAction(listNow([unread], []), null)).toBe('none');
  });
});
