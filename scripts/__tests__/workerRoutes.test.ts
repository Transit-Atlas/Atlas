import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APEX_SITE_URL, BETA_SITE_URL, MCP_ORIGIN, SITE_URL } from '../../shared/rules/paths';
import { readWorkerRoutes, savedWorkerRoutes } from '../ops/workerRoutes';

// CIV-7252: which Worker each address leads to, saved by the daily deploy for the uptime check.
describe('where each address leads', () => {
  afterEach(() => vi.unstubAllGlobals());
  const api = (domains: unknown, workers: unknown, status = 200) => vi.stubGlobal('fetch', async (url: string) => Response.json({ success: status === 200, result: url.includes('/domains') ? domains : workers }, { status }));
  const worker = (id: string, ...patterns: string[]) => ({ id, routes: patterns.map(pattern => ({ pattern })) });
  const rehearsal = worker('atlas-site-test', 'switchtest.transitatlas.fyi/*');
  const saved = (body: string) => { const file = join(mkdtempSync(join(tmpdir(), 'routes-')), 'worker-routes.json'); writeFileSync(file, body); return file; };
  const [www, apex, beta, mcp] = [SITE_URL, APEX_SITE_URL, BETA_SITE_URL, MCP_ORIGIN].map(url => new URL(url).host) as [string, string, string, string];
  const now = Date.parse('2026-12-27T12:00:00Z');

  it('takes a route on the whole host over a custom domain, and leaves out one on part of it', async () => {
    api([{ hostname: beta, service: 'one' }, { hostname: www, service: 'two' }], [rehearsal, worker('three', `${www}/*`, `${mcp}/*`), worker('four', `${beta}/api/*`), { id: 'five', routes: null }, { id: 'six' }]);
    expect((await readWorkerRoutes()).byHost).toEqual({ [beta]: 'one', [www]: 'three', [mcp]: 'three' });
  });
  it('saves nothing when the routes are left out, or the route we know leads to another Worker', async () => {
    const switchtest = 'switchtest.transitatlas.fyi/*';
    for (const workers of [[], [{ id: 'atlas-site-test' }], [{ id: 'atlas-site-test', routes: null }], [worker('atlas-site-test')], [worker('atlas-site-live', switchtest)], [worker('atlas-site-live', `${www}/*`)]]) {
      api([{ hostname: beta, service: 'one' }], workers);
      await expect(readWorkerRoutes()).rejects.toThrow('nothing saved');
    }
  });
  it('keeps only our own addresses: the account holds others, and the log and the saved file are public', async () => {
    api([{ hostname: www, service: 'one' }, { hostname: 'someone-else.test', service: 'secret' }, { hostname: `new.${apex}`, service: 'secret' }], [rehearsal, worker('two', `${apex}/*`), worker('secret', `unannounced.${apex}/*`)]);
    expect((await readWorkerRoutes()).byHost).toEqual({ [www]: 'one', [apex]: 'two' });
  });
  it('never repeats what Cloudflare sent in an error', async () => {
    for (const body of ['someone-else.test is not JSON', '{"success":false,"errors":["someone-else.test"]}']) {
      vi.stubGlobal('fetch', async () => new Response(body));
      const error = await readWorkerRoutes().then(() => 'no error', e => String(e));
      expect(error).toContain('gave no list');
      expect(error).not.toContain('someone-else');
    }
  });
  it('saves nothing when Cloudflare refuses', async () => {
    api([], [], 403);
    await expect(readWorkerRoutes()).rejects.toThrow('HTTP 403');
  });
  it('is used while it is at most 26 hours old', () => {
    const list = (readAt: string) => savedWorkerRoutes(saved(JSON.stringify({ readAt, byHost: { 'a.test': 'one' } })), now);
    expect(list('2026-12-26T10:10:00Z')).toHaveProperty('byHost');
    expect(list('2026-12-26T09:50:00Z')).toEqual({ reason: "the daily deploy's list of where each address leads is 26 hours old" });
    expect(savedWorkerRoutes(saved('{}'), now)).toHaveProperty('reason');
    expect(savedWorkerRoutes(undefined, now)).toEqual({ reason: "the daily deploy's list of where each address leads is missing" });
  });
  it('is saved by the daily deploy, even when the deploy itself fails', () => {
    const job = /\n  worker-routes:\n([\s\S]*?)\n  mcp-files:/.exec(readFileSync('.github/workflows/vercel-daily-deploy.yml', 'utf8'))![1]!;
    expect(job).toContain('uses: ./.github/workflows/worker-routes.yml');
    expect(job).not.toContain('needs:');
  });
});
