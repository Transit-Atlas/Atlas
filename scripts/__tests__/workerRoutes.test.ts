import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readWorkerRoutes, savedWorkerRoutes } from '../ops/workerRoutes';

// CIV-7252: which Worker each address leads to, saved by the daily deploy for the uptime check.
describe('where each address leads', () => {
  afterEach(() => vi.unstubAllGlobals());
  const api = (domains: unknown, routes: unknown, status = 200) => vi.stubGlobal('fetch', async (url: string) => Response.json({ success: status === 200, result: url.includes('/domains') ? domains : routes }, { status }));
  const saved = (body: string) => { const file = join(mkdtempSync(join(tmpdir(), 'routes-')), 'worker-routes.json'); writeFileSync(file, body); return file; };
  const now = Date.parse('2026-12-27T12:00:00Z');

  it('takes a route on the whole host over a custom domain, and leaves out one on part of it', async () => {
    api([{ hostname: 'a.test', service: 'one' }, { hostname: 'b.test', service: 'two' }], [{ pattern: 'b.test/*', script: 'three' }, { pattern: 'a.test/api/*', script: 'four' }, { pattern: 'c.test/*' }]);
    expect((await readWorkerRoutes()).byHost).toEqual({ 'a.test': 'one', 'b.test': 'three', 'c.test': null });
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
