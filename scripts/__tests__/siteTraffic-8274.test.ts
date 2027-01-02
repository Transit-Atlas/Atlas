// CIV-8274: www and beta are on Cloudflare, so a spike is counted from its figures, and figures that are missing never pass as "no spike".
import { describe, expect, it } from 'vitest';
import { ALARM_MARKER, oneIssueAction } from '../ops/oneIssue';
import { markedSites, overLimit, siteTraffic, trafficIssueBody } from '../ops/site-traffic-check';
import { ROWS, SITES, requestsByDay, siteRequests, type Graphql, type SiteRequests } from '../ops/siteRequests';

const NOW = Date.parse('2027-01-02T12:30:00Z');
const [www, beta] = SITES;
const row = (host: string, hoursAgo: number, requests: number, status = 200): SiteRequests =>
  ({ host, hour: `${new Date(NOW - hoursAgo * 3_600_000).toISOString().slice(0, 13)}:00:00Z`, status, requests });
const quiet = [row(www.hosts[0], 1, 400), row(beta.hosts[0], 1, 90)];

describe('the hourly traffic check', () => {
  it('adds up each site, errors and the bare address too, and nothing of any other address', () => {
    const got = siteTraffic([...quiet, row(www.hosts[1], 2, 5, 308), row(www.hosts[0], 2, 3, 500), row('data.transitatlas.fyi', 1, 70_000)], NOW);
    expect(got.map(t => [t.site, t.requests])).toEqual([['www', 408], ['beta', 90]]);
    expect(overLimit(got)).toEqual([]);
  });

  it('opens one issue for the site over its limit, and closes it once it is back under', () => {
    const over = overLimit(siteTraffic([...quiet, row(www.hosts[0], 3, www.limit)], NOW));
    expect(over.map(t => t.site)).toEqual(['www']);
    const body = trafficIssueBody([{ ...over[0], pages: [['/', 9000]], browsers: [['curl/8 `@someone`\nhi', 8000], ['', 2]] }], 'https://run');
    expect(body).toContain('www: 36,400 requests in the last 24 hours (limit 36,000)');
    expect(body).toContain('2027-01-02 09:00, 36,000');
    // A visitor picks their browser's name, so it stays inside the code marks.
    expect(body).toContain('`curl/8  @someone  hi` 8,000; `(none)` 2');
    expect(trafficIssueBody(over)).toContain("Pages asked for most: couldn't be read");
    expect(body).toMatch(ALARM_MARKER);
    expect(oneIssueAction(['www'], null)).toBe('open');
    expect(oneIssueAction(['www'], markedSites(body))).toBe('none');
    expect(oneIssueAction([], markedSites(body))).toBe('close');
  });

  it('stays quiet on the busiest ordinary days and catches the spike of December 26', () => {
    const day = (w: number, b: number) => overLimit(siteTraffic([row(www.hosts[0], 2, w), row(beta.hosts[0], 2, b)], NOW)).map(t => t.site);
    expect(day(16_415, 5_562)).toEqual([]);
    expect(day(61_536, 51_794)).toEqual(['www', 'beta']);
  });

  it('stops when a site has no count, when a day is refused, and when an answer was cut short', async () => {
    expect(() => siteTraffic([quiet[0]], NOW)).toThrow('no requests for beta');
    expect(() => siteTraffic([quiet[1]], NOW)).toThrow('no requests for www');
    const answer = (rows: number): Graphql => async <T,>() => ({ viewer: { accounts: [{ r: Array.from({ length: rows }, () => ({ count: 1, dimensions: { clientRequestHTTPHost: www.hosts[0], datetimeHour: quiet[0].hour, edgeResponseStatus: 200 } })) }] } }) as T;
    expect(await siteRequests(answer(2), 'a', NOW, 1)).toEqual([row(www.hosts[0], 1, 1), row(www.hosts[0], 1, 1)]);
    await expect(siteRequests(answer(ROWS), 'a', NOW, 1)).rejects.toThrow('cut its answer short');
    await expect(siteRequests(async <T,>() => ({ viewer: { accounts: [] } }) as T, 'a', NOW, 1)).rejects.toThrow('no figures');
    let asked = 0;
    await expect(siteRequests(async <T,>() => { if (++asked === 8) throw new Error('too old'); return answer(1)('', {}) as T; }, 'a', NOW, 8)).rejects.toThrow('too old');
  });

  it('totals each of the last days, the newest first', () => {
    expect(requestsByDay([...quiet, row(www.hosts[1], 23, 7), row(www.hosts[0], 26, 11)], NOW, 3).map(d => d.days)).toEqual([[407, 11, 0], [90, 0, 0]]);
  });

  it('asks a day at a time, back to back, with no gap', async () => {
    const asked: Array<Record<string, unknown>> = [];
    await siteRequests(async <T,>(_: string, v: Record<string, unknown>) => { asked.push(v); return { viewer: { accounts: [{ r: [] }] } } as T; }, 'a', NOW, 8);
    expect(asked[0].to).toBe('2027-01-02T12:30:00.000Z');
    expect(asked.slice(1).map(a => a.to)).toEqual(asked.slice(0, -1).map(a => a.from));
    expect(asked[7].from).toBe('2026-12-25T12:30:00.000Z');
  });
});
