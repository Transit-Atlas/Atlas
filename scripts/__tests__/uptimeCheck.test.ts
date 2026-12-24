import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest';
import { downMarker, downReason, issueBody, markerNames, UPTIME_TARGETS } from '../ops/uptime-check';
import { oneIssueAction } from '../ops/oneIssue';

// CIV-3834: the 15-minute uptime check and its one GitHub issue.
describe('the uptime check', () => {
  it('checks the site and beta (each at its address and its Worker), the data bucket, the hosted MCP and atlas-live-read, one GET each', () => {
    expect(UPTIME_TARGETS.map(t => t.name)).toEqual(['Site', 'Site (Cloudflare Worker)', 'Beta site', 'Beta site (Cloudflare Worker)', 'Data (release pointer)', 'Hosted MCP', 'Live read server (atlas-live-read)']);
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
