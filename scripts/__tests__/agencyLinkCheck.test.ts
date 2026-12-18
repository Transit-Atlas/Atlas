import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { collectLinks, isBlocked, isDead, isRedirected, linkCheckIssueAction, linkCheckIssueBody, LINK_ISSUE_TITLE, type LinkResult } from '../ops/agency-link-check';
import { checkLinkAnswer } from '../audit/expired-feed-links/linkCheck';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';
import type { OnDemandSource } from '../../shared/onDemand/onDemandSources';

// CIV-4652: the monthly agency website link check and its one issue.
const onDemand = (slug: string, url: string, zoneUrl: string) => ({
  slug,
  area: { serviceName: 'x', sourceUrl: url, sourceLabel: 'x', sourceRetrievedAt: '2026-12-01', zoneMetadata: { A: { hoursSource: { url: zoneUrl } } } },
  features: [{ type: 'Feature', geometry: null, properties: { areaName: 'A', sourceUrl: url } }],
}) as unknown as OnDemandSource;

const result = (url: string, answer: LinkResult['check'] & { httpStatus?: number; finalUrl?: string }): LinkResult => {
  const { httpStatus, finalUrl, ...check } = answer;
  return { url, usedBy: ['a website'], check, ...(httpStatus !== undefined ? { httpStatus } : {}), ...(finalUrl ? { finalUrl } : {}) };
};

describe('the monthly agency website link check', () => {
  it('collects each agency website and on-demand link once, with where each is used, and skips non-web values', () => {
    const links = collectLinks(
      [{ slug: 'a', websiteUrl: 'https://a.example/' }, { slug: 'b', websiteUrl: 'https://a.example' }, { slug: 'c', websiteUrl: 'mailto:x@y' }, { slug: 'd' }],
      [onDemand('a', 'https://a.example/on-demand', 'https://a.example/hours')],
    );
    expect(links).toEqual([
      { url: 'https://a.example/', usedBy: ['a website', 'b website'] },
      { url: 'https://a.example/hours', usedBy: ['a on-demand'] },
      { url: 'https://a.example/on-demand', usedBy: ['a on-demand'] },
    ]);
  });

  it('opens or updates the issue while a link is dead or redirected, and closes it when none is', () => {
    const dead = [result('https://x', { verified: false, detail: 'the link answered with HTTP 404', httpStatus: 404 })];
    const moved = [result('https://x', { verified: true, detail: 'web page', finalUrl: 'https://y', httpStatus: 200 })];
    const fine = [result('https://x', { verified: true, detail: 'web page', httpStatus: 200 })];
    expect(linkCheckIssueAction(dead, false)).toBe('open');
    expect(linkCheckIssueAction(moved, true)).toBe('update');
    expect(linkCheckIssueAction(fine, true)).toBe('close');
    expect(linkCheckIssueAction(fine, false)).toBe('none');
  });

  it('lists dead and redirected links in the issue, with where each is used', () => {
    const body = linkCheckIssueBody([
      result('https://dead.example', { verified: false, detail: 'the link answered with HTTP 404', httpStatus: 404 }),
      result('https://old.example', { verified: true, detail: 'web page', finalUrl: 'https://new.example/', httpStatus: 200 }),
      result('https://shy.example', { verified: false, detail: 'the link answered with HTTP 403', httpStatus: 403 }),
    ]);
    expect(body).toContain('## Dead (1)\n- https://dead.example (a website): the link answered with HTTP 404');
    expect(body).toContain('## Redirected (1)\n- https://old.example (a website): now goes to https://new.example/');
    expect(body).toContain('- https://shy.example (a website): the link answered with HTTP 403');
  });

  it('sorts answers: no answer or 404 is dead, 403/429 blocked the check, a 2xx zip works, http to https or www is no move', () => {
    expect(isDead(result('https://x', { verified: false, detail: 'the link did not respond' }))).toBe(true);
    expect(isDead(result('https://x', { verified: false, detail: 'HTTP 503', httpStatus: 503 }))).toBe(true);
    const blocked = result('https://x', { verified: false, detail: 'HTTP 403', httpStatus: 403 });
    expect([isBlocked(blocked), isDead(blocked)]).toEqual([true, false]);
    expect(isDead(result('https://x/zones.kmz', { verified: false, detail: 'a zip file without timetable files', httpStatus: 200 }))).toBe(false);
    expect(isRedirected(result('http://a.example/', { verified: true, detail: 'web page', finalUrl: 'https://www.a.example', httpStatus: 200 }))).toBe(false);
    expect(isRedirected(result('http://a.example/', { verified: true, detail: 'web page', finalUrl: 'https://a.example/metro', httpStatus: 200 }))).toBe(true);
  });

  it('notes where a redirect left the link, and not for a trailing-slash or same-address answer', async () => {
    const page = (status: number, location?: string) => new Response(status >= 300 && status < 400 ? null : '<html></html>', { status, headers: location ? { location, 'content-type': 'text/html' } : { 'content-type': 'text/html' } });
    const hops: Record<string, Response> = {
      'https://old.example/': page(301, 'https://new.example/home'),
      'https://new.example/home': page(200),
      'https://same.example/a': page(301, 'https://same.example/a/'),
      'https://same.example/a/': page(200),
    };
    const fetchImpl = async (url: string) => hops[url] ?? page(404);
    expect((await checkLinkAnswer('https://old.example/', fetchImpl)).finalUrl).toBe('https://new.example/home');
    expect((await checkLinkAnswer('https://same.example/a', fetchImpl)).finalUrl).toBeUndefined();
  });

  it('runs monthly and by hand, read-only, filing in the issues repo', () => {
    const yml = readFileSync('.github/workflows/agency-link-check.yml', 'utf8');
    expect(TIMED_JOBS.find(j => j.workflow === 'agency-link-check.yml')).toMatchObject({ monthDay: 1, hours: [14] }); // CIV-6370: started by the Cloudflare cron
    expect(yml).toContain('workflow_dispatch');
    expect(yml).toContain('contents: read');
    expect(yml).not.toMatch(/contents: write|R2_/);
    expect(yml).toContain('ATLAS_INTERNAL_ISSUES_TOKEN');
    expect(LINK_ISSUE_TITLE).toBe('Agency website links that no longer work');
  });
});
