import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAILY_DEPLOY_UTC, MCP_BANK_UTC, dispatchDailyDeploy, dispatchUptimeCheck, workflowsFor } from '../../workers/daily-deploy-cron/src/index';

// CIV-3277: GitHub ran the daily deploy's own cron 7-11 hours late, so a Cloudflare cron starts it instead.
const root = join(import.meta.dirname, '../..');
const wf = readFileSync(join(root, '.github/workflows/vercel-daily-deploy.yml'), 'utf8');
const wrangler = readFileSync(join(root, 'workers/daily-deploy-cron/wrangler.jsonc'), 'utf8');
const uptimeWf = readFileSync(join(root, '.github/workflows/uptime-check.yml'), 'utf8');
const ignoreBuild =readFileSync(join(root, 'scripts/vercel-ignore-build.sh'), 'utf8');

describe('the daily deploy starts from the Cloudflare cron (CIV-3277)', () => {
  it('has no GitHub schedule, only workflow_dispatch, so it never deploys twice a day', () => {
    expect(wf).not.toMatch(/^\s+schedule:/m);
    expect(wf).toMatch(/^\s+workflow_dispatch:/m);
  });

  it('starts the daily deploy at 10:05 UTC, inside the Vercel ignored-build step\'s daily window', () => {
    const cron = wrangler.match(/"crons":\s*\["([^"]+)"\]/)?.[1];
    const [minutes, hourField] = cron!.split(' ');
    expect(hourField).toBe('*');
    expect(minutes.split(',').map(Number)).toContain(DAILY_DEPLOY_UTC.minute);
    const start = Number(ignoreBuild.match(/^DAILY_WINDOW_START_UTC=(\d+)/m)?.[1]);
    const hours = Number(ignoreBuild.match(/^DAILY_WINDOW_HOURS=(\d+)/m)?.[1]);
    expect(DAILY_DEPLOY_UTC.hour).toBeGreaterThanOrEqual(start);
    expect(DAILY_DEPLOY_UTC.hour).toBeLessThan(start + hours);
    expect(workflowsFor(Date.UTC(2026, 11, 4, 10, 5))).toEqual(['uptime-check.yml', 'vercel-daily-deploy.yml']);
    expect(workflowsFor(Date.UTC(2026, 11, 4, 10, 20))).toEqual(['uptime-check.yml']);
    expect(workflowsFor(Date.UTC(2026, 11, 4, 22, 5))).not.toContain('vercel-daily-deploy.yml'); // only asks whether one may start (CIV-5857)
  });

  it('starts the weekly MCP question bank on Mondays at 12:05 UTC, after the deploy (CIV-3199)', () => {
    const cron = wrangler.match(/"crons":\s*\["([^"]+)"\]/)?.[1];
    expect(cron!.split(' ')[0].split(',').map(Number)).toContain(MCP_BANK_UTC.minute);
    expect(workflowsFor(Date.UTC(2026, 11, 14, 12, 5))).toEqual(['uptime-check.yml', 'mcp-bank-weekly.yml', 'change-record-weekly.yml']);
    expect(workflowsFor(Date.UTC(2026, 11, 15, 12, 5))).toEqual(['uptime-check.yml']);
    expect(workflowsFor(Date.UTC(2026, 11, 14, 12, 20))).toEqual(['uptime-check.yml']);
    expect(readFileSync(join(root, '.github/workflows/mcp-bank-weekly.yml'), 'utf8')).not.toMatch(/^\s*schedule:/m);
  });

  it('starts the uptime check every 15 minutes (CIV-4015), as a real run, with no GitHub schedule', async () => {
    const cron = wrangler.match(/"crons":\s*\["([^"]+)"\]/)?.[1];
    const minutes = cron!.split(' ')[0].split(',').map(Number);
    expect(minutes).toHaveLength(4);
    for (let i = 1; i < minutes.length; i++) expect(minutes[i] - minutes[i - 1]).toBe(15);
    expect(uptimeWf).not.toMatch(/^\s+schedule:/m);
    expect(uptimeWf).toMatch(/^\s+workflow_dispatch:/m);
    const ok = vi.fn(async () => new Response(null, { status: 204 }));
    await dispatchUptimeCheck({ GITHUB_DISPATCH_TOKEN: 't' }, ok as unknown as typeof fetch);
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/Transit-Atlas/Atlas/actions/workflows/uptime-check.yml/dispatches');
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main', inputs: { dry_run: 'false' } });
  });

  it('is deployed by the daily deploy, not by hand (CIV-4015, one-week bar)', () => {
    expect(wf).toMatch(/working-directory: workers\/daily-deploy-cron\n\s+run: npx --yes wrangler@[\d.]+ deploy -c wrangler\.jsonc/);
  });

  it('dispatches the workflow on main and fails on anything but 204', async () => {
    const ok = vi.fn(async () => new Response(null, { status: 204 }));
    await dispatchDailyDeploy({ GITHUB_DISPATCH_TOKEN: 't' }, ok as unknown as typeof fetch);
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/Transit-Atlas/Atlas/actions/workflows/vercel-daily-deploy.yml/dispatches');
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main' });
    const denied = vi.fn(async () => new Response('Bad credentials', { status: 401 }));
    await expect(dispatchDailyDeploy({ GITHUB_DISPATCH_TOKEN: 't' }, denied as unknown as typeof fetch)).rejects.toThrow('401');
    await expect(dispatchDailyDeploy({ GITHUB_DISPATCH_TOKEN: '' }, ok as unknown as typeof fetch)).rejects.toThrow('not set');
  });
});
