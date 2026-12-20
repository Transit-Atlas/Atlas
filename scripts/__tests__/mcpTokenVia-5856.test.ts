import { describe, expect, it, vi, afterEach } from 'vitest';
import { reportTokenVia, TOKEN_VIA_SQL, TOKEN_VIA_TITLE, tokenViaBody, tokenViaDue, type TokenViaRow } from '../ops/mcp-token-via';

// CIV-5856: from Dec 30, 2026 the daily health check files one issue saying whether any MCP link uses ?key=.
const row = (via: string, tester: string, calls: number): TokenViaRow => ({ via, tester, calls, first: '2026-12-16T11:00:00Z' });
const DUE = Date.parse('2026-12-30T11:20:00Z');
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

/** GitHub and Cloudflare answers; returns the issues filed. */
function stub(rows: TokenViaRow[] | null, titles: string[] = []) {
  vi.stubEnv('CLOUDFLARE_API_TOKEN', 'x'); vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'y'); vi.stubEnv('ISSUES_TOKEN', 'z'); vi.stubEnv('ATLAS_INTERNAL_ISSUES_TOKEN', 'z');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const filed: { title: string; body: string }[] = [];
  const fetched = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('cloudflare')) return rows ? Response.json({ success: true, result: [{ results: rows }] }) : new Response('', { status: 403 });
    if (init?.method === 'POST') { filed.push(JSON.parse(String(init.body))); return Response.json({ number: 1 }); }
    return Response.json(titles.map(title => ({ title })));
  });
  vi.stubGlobal('fetch', fetched);
  return { filed, log, fetched };
}

describe('the Dec 30 ?key= count (CIV-5856)', () => {
  it('is due from Dec 30, also on a later day if that run was missed', () => {
    expect(tokenViaDue(Date.parse('2026-12-29T23:59:00Z'))).toBe(false);
    expect(tokenViaDue(DUE)).toBe(true);
    expect(tokenViaDue(Date.parse('2027-01-02T11:20:00Z'))).toBe(true);
  });
  it('says it can go only when calls were logged and none used ?key=', () => {
    expect(tokenViaBody([row('path', 'A', 5), row('header', 'B', 2)])).toContain('No call used ?key=');
    expect(tokenViaBody([row('path', 'A', 5), row('query', 'B', 2)])).toContain('2 calls used ?key=**, from: B (2)');
    expect(tokenViaBody([])).toContain('says nothing about ?key=');
    expect(tokenViaBody([])).not.toContain('can be removed');
  });
  it('does nothing before the day, files once on it, and never again', async () => {
    const before = stub([row('path', 'A', 5)]);
    await reportTokenVia(Date.parse('2026-12-20T11:20:00Z'), false);
    expect(before.fetched).not.toHaveBeenCalled();
    const due = stub([row('query', 'Some link', 5)]);
    await reportTokenVia(DUE, false);
    expect(due.filed.map(f => f.title)).toEqual([TOKEN_VIA_TITLE]);
    // The code repo's run logs are public: no link's name is printed.
    expect(due.log.mock.calls.flat().join(' ')).not.toContain('Some link');
    const again = stub([row('path', 'A', 5)], [TOKEN_VIA_TITLE]);
    await reportTokenVia(DUE + 86_400_000, false);
    expect(again.filed).toEqual([]);
  });
  it('a log it cannot read is an error, never a zero', async () => {
    const { filed } = stub(null);
    await expect(reportTokenVia(DUE, false)).rejects.toThrow('HTTP 403');
    expect(filed).toEqual([]);
  });
  it('reads counts only, with no token or question', () => {
    expect(TOKEN_VIA_SQL).toMatch(/^SELECT token_via AS via, tester, COUNT\(\*\)/);
    expect(TOKEN_VIA_SQL).not.toMatch(/token_hash|full_link|question|args/);
  });
});
