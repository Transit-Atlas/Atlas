import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APEX_SITE_URL, BETA_SITE_URL, DEFAULT_R2_PUBLIC_URL, LIVE_READ_ORIGIN, MCP_ORIGIN, MCP_WORKERS_DEV_ORIGIN, PREVIEW_SITE_URL, SITE_LIVE_WORKER_ORIGIN, SITE_TEST_DATA_PATH, SITE_TEST_ORIGIN, SITE_URL,
} from '../../shared/rules/paths';
import { LIVE_CLOUD_ORIGIN } from '../../shared/liveCloud';
import { MCP_PILOT_ORIGIN, mcpTesterLink } from '../../shared/mcpTesters';
import { MCP_SETUP } from '../../shared/mcpDocsCopy';

// CIV-4279: every Atlas origin is typed once, in shared/rules/paths.ts. Code imports it; files that can't import are
// checked here to match it. (Absorbs the old LIVE_READ_URL check; MCP_URL is also kept in mcpDailyDeploy.test.ts.)
const root = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const ORIGIN_FILE = 'shared/rules/paths.ts';
const THIS_FILE = 'scripts/__tests__/originsGuard.test.ts';

describe('one source for every Atlas origin (CIV-4279)', () => {
  it('the older names are the same values', () => {
    expect(LIVE_CLOUD_ORIGIN).toBe(LIVE_READ_ORIGIN);
    expect(MCP_PILOT_ORIGIN).toBe(MCP_ORIGIN);
  });

  it('the deploy workflow env values match the constants', () => {
    const wf = read('.github/workflows/vercel-daily-deploy.yml');
    expect(wf).toMatch(new RegExp(`^  MCP_URL: ${MCP_ORIGIN}$`, 'm'));
    expect(wf).toMatch(new RegExp(`^  LIVE_READ_URL: ${LIVE_READ_ORIGIN}$`, 'm'));
    expect(wf).toMatch(new RegExp(`^  MCP_WORKER_URL: ${MCP_WORKERS_DEV_ORIGIN}$`, 'm'));
  });

  it('the Cloudflare test copy is built for and checked at its own address (CIV-6007)', () => {
    const wf = read('.github/workflows/cloudflare-site-test.yml');
    expect(wf).toMatch(new RegExp(`^  SITE_TEST_URL: ${SITE_TEST_ORIGIN}$`, 'm'));
    expect(wf).toMatch(new RegExp(`^  SITE_TEST_DATA_URL: ${SITE_TEST_ORIGIN}${SITE_TEST_DATA_PATH}$`, 'm'));
    expect(wf).toMatch(new RegExp(`^  SITE_LIVE_WORKER_URL: ${SITE_LIVE_WORKER_ORIGIN}$`, 'm')); // CIV-6012
    const config = read('workers/atlas-site-test/wrangler.jsonc');
    expect(config).toContain(`"name": "${new URL(SITE_TEST_ORIGIN).host.split('.')[0]}"`);
    // CIV-6008: the Worker answers every address (vercel.json's rules); the data path is still its own (src/index.ts).
    expect(config).toContain('"run_worker_first": true');
    expect(read('workers/atlas-site-test/src/index.ts')).toContain('SITE_TEST_DATA_PATH');
    expect(config).not.toMatch(/"routes?"|custom_domain/);
    expect(read('workers/atlas-site-test/_headers')).toMatch(/^\/\*\n\s+X-Robots-Tag: noindex, nofollow$/m);
    // CIV-6008: the only put is the share picture into Cloudflare's cache; the bucket is never written.
    expect(read('workers/atlas-site-test/src/index.ts')).not.toMatch(/(bucket|ATLAS_DATA)\.(put|delete|createMultipartUpload|resumeMultipartUpload)\(/);
  });

  it('the Worker configs name the data origin and the MCP address', () => {
    for (const f of ['wrangler.jsonc', 'wrangler.perf.jsonc', 'wrangler.pilot-test.jsonc']) {
      expect(read(`workers/atlas-mcp/${f}`)).toContain(`"DATA_ORIGIN": "${DEFAULT_R2_PUBLIC_URL}"`);
    }
    expect(read('workers/atlas-mcp/wrangler.jsonc')).toContain(`"pattern": "${new URL(MCP_ORIGIN).host}"`);
  });

  it('static files that cannot import use the same site address', () => {
    const html = read('index.html');
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}/" />`);
    expect(read('public/robots.txt')).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    const sitemap = read('public/sitemap.xml');
    for (const loc of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) expect(loc[1].startsWith(`${SITE_URL}/`)).toBe(true);
    // Every Atlas address in index.html is the public site's.
    for (const u of html.matchAll(/https?:\/\/[a-z0-9.-]*transitatlas\.fyi/g)) expect(u[0]).toBe(SITE_URL);
  });

  it('scripts/ops/verify-deployments.mts imports its default addresses (CIV-5028)', () => {
    const src = read('scripts/ops/verify-deployments.mts');
    for (const name of ['SITE_URL', 'PREVIEW_SITE_URL', 'BETA_SITE_URL']) expect(src).toContain(`?? ${name}`);
  });

  it('config/r2-staging-cors.json lists only Atlas origins it should (known exception: JSON, no imports)', () => {
    const origins = (JSON.parse(read('config/r2-staging-cors.json')) as { rules: Array<{ allowed?: { origins?: string[] } }> })
      .rules.flatMap((r) => r.allowed?.origins ?? []);
    expect(origins.length).toBeGreaterThan(0);
    for (const o of origins.filter((x) => x.includes('transitatlas.fyi'))) {
      expect([SITE_URL, BETA_SITE_URL, PREVIEW_SITE_URL, APEX_SITE_URL, 'https://www.beta.transitatlas.fyi']).toContain(o);
    }
  });

  it('no TS/JS source types an Atlas origin by hand', () => {
    const files = execFileSync('git', ['ls-files', 'src', 'shared', 'mcp', 'scripts', 'local-api', 'api', 'workers', 'pipeline'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => /\.(ts|tsx|mjs|js|cjs)$/.test(f))
      .filter((f) => !/\.d\.ts$/.test(f))
      .filter((f) => f !== ORIGIN_FILE && f !== THIS_FILE);
    // CIV-4245 step 3: the MCP host (with or without https://) and any workers.dev address, in tests as well; tests may
    // still type the site's own addresses as fixtures.
    const mcpOrWorker = /\bmcp\.transitatlas\.fyi|[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/;
    const anyOrigin = new RegExp(`https?:\\/\\/(?:[a-z0-9-]+\\.)*transitatlas\\.fyi|${mcpOrWorker.source}`);
    const offenders: string[] = [];
    for (const f of files) {
      const origin = /\.test\.|__tests__/.test(f) ? mcpOrWorker : anyOrigin;
      read(f).split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
        if (origin.test(line)) offenders.push(`${f}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  // CIV-4245 step 3: every MCP link, real or placeholder, is built on MCP_ORIGIN by mcpTesterLink.
  it('MCP links are built on the shared address', () => {
    expect(mcpTesterLink('abc')).toBe(`${MCP_ORIGIN}/t/abc/mcp`);
    expect(MCP_SETUP.link.startsWith(`${MCP_ORIGIN}/t/`)).toBe(true);
    expect(read('workers/atlas-mcp/src/index.ts')).toContain('link: mcpTesterLink(token,');
  });

  it('docs name only the known MCP and workers.dev addresses', () => {
    const known = [MCP_ORIGIN, MCP_WORKERS_DEV_ORIGIN, LIVE_READ_ORIGIN];
    const files = execFileSync('git', ['ls-files', '*.md'], { cwd: root, encoding: 'utf8' }).split('\n')
      .filter((f) => f && !/^CHANGELOG|^docs\/product\/decisions\//.test(f));
    const offenders: string[] = [];
    for (const f of files) {
      for (const m of read(f).matchAll(/https?:\/\/(?:mcp\.transitatlas\.fyi|[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev)/g)) {
        if (!known.includes(m[0])) offenders.push(`${f}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
