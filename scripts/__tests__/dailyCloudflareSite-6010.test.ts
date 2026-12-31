import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// CIV-6010: the daily deploy also builds the Cloudflare copy of the site at the site's commit, beside Vercel.
type Step = { name?: string; id?: string; if?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; 'continue-on-error'?: string };
type Wf = { on: Record<string, { inputs?: Record<string, unknown> } | null>; jobs: Record<string, { needs?: string | string[]; if?: string; uses?: string; with?: Record<string, unknown>; secrets?: string; steps?: Step[] }> };
const wf = (f: string) => load(readFileSync(`.github/workflows/${f}`, 'utf8')) as Wf;

describe('the daily deploy keeps the Cloudflare copy on main (CIV-6010)', () => {
  it('calls the test-copy workflow at the site commit after the deploy, never on a check-only run', () => {
    const job = wf('vercel-daily-deploy.yml').jobs['cloudflare-site'];
    expect(job.needs).toEqual(['deploy', 'history-list']);
    expect(job.uses).toBe('./.github/workflows/cloudflare-site-test.yml');
    expect(job.with).toEqual({ ref: '${{ needs.deploy.outputs.sha }}', report_only: true });
    expect(job.if).toContain('!inputs.check_only');
    expect(job.secrets).toBe('inherit');
  });

  it('the test-copy workflow builds the commit it is given and publishes it only through the check (CIV-7305)', () => {
    const test = wf('cloudflare-site-test.yml');
    expect(Object.keys(test.on.workflow_call?.inputs ?? {})).toEqual(['site', 'ref', 'report_only']);
    const steps = test.jobs.deploy.steps!;
    expect(steps[0].with?.ref).toBe('${{ inputs.ref || github.sha }}');
    const text = readFileSync('.github/workflows/cloudflare-site-test.yml', 'utf8');
    expect(text).not.toContain('$GITHUB_SHA');
    expect(text.match(/\$SITE_SHA/g)?.length).toBeGreaterThanOrEqual(2);
    // No step goes live by itself, none may fail quietly but the History list's (the daily health check says so, CIV-7839), and the browser check comes before the upload.
    expect(text).not.toMatch(/wrangler\S* (?:deploy|versions|rollback)/);
    expect(steps.filter(s => s['continue-on-error'] !== undefined).map(s => s.name)).toEqual(['Take the History list from the daily deploy']);
    const at = (what: string) => steps.findIndex(s => s.run?.includes(what));
    expect(at('scripts/ci/mapVisible.ts dist')).toBeGreaterThan(at('npm run build:vercel'));
    expect(steps.findIndex(s => s.id === 'publish')).toBeGreaterThan(at('scripts/ci/mapVisible.ts dist'));
    // "yes" is said last, so a failed check can't say it.
    expect(steps.find(s => s.id === 'publish')?.run?.trim().split('\n').map(l => l.trim().split(' ').slice(0, 3).join(' '))).toEqual(['set -euo pipefail', 'npx tsx scripts/ops/publish-checked-site.ts', 'echo "published=yes" >>']);
  });

  it('a failed live copy fails the daily run; test and beta leave it green, and the report names each one (CIV-7305)', () => {
    const { jobs } = wf('vercel-daily-deploy.yml');
    expect(jobs['cloudflare-live'].with).toEqual({ site: 'live', ref: '${{ needs.deploy.outputs.sha }}' });
    expect((wf('cloudflare-site-test.yml').jobs.deploy as { 'continue-on-error'?: string })['continue-on-error']).toBe('${{ inputs.report_only == true }}');
    expect(jobs['cloudflare-report'].needs).toEqual(['deploy', 'cloudflare-site', 'cloudflare-beta', 'cloudflare-live']);
    const step = jobs['cloudflare-report'].steps![0];
    const report = (env: Record<string, string>, open = '') => {
      const dir = mkdtempSync(join(tmpdir(), 'cf-report-'));
      try {
        // A stand-in gh: it answers the search, and writes down anything it is asked to change.
        writeFileSync(join(dir, 'gh'), `#!/bin/bash\nif [ "$2" = list ]; then printf '%s' '${open}'; else printf '%s\\n' "$@" >> "${dir}/said"; fi\n`, { mode: 0o755 });
        const ran = spawnSync('bash', ['-c', step.run!], { env: { PATH: `${dir}:${process.env.PATH}`, SHA: 'abc', RUN_URL: 'https://run', ...env }, encoding: 'utf8' });
        expect(ran.status, ran.stderr).toBe(0);
        return existsSync(join(dir, 'said')) ? readFileSync(join(dir, 'said'), 'utf8') : '';
      } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    const ok = { LIVE: 'yes', BETA: 'yes', TEST: 'yes' };
    expect(report(ok)).toBe('');
    expect(report(ok, '7')).toMatch(/^issue\nclose\n7\n/);
    for (const [key, name] of [['LIVE', 'atlas-site-live'], ['BETA', 'atlas-site-beta'], ['TEST', 'atlas-site-test']]) {
      const said = report({ ...ok, [key]: '' });
      expect(said).toMatch(/^issue\ncreate\n--title\nCloudflare site not updated\n/);
      expect(said.match(/atlas-site-\w+/g)).toEqual([name]);
      expect(report({ ...ok, [key]: '' }, '7')).toMatch(/^issue\ncomment\n7\n/);
    }
  });

  it("never puts the noindex file in the live copy's build (CIV-7304)", () => {
    const build = wf('cloudflare-site-test.yml').jobs.deploy.steps!.find(s => s.name === 'Build the site')!;
    const copies = build.run!.split('\n').filter(l => l.includes('_headers'));
    expect(copies).toEqual(['if [ "$SITE" != live ]; then cp workers/atlas-site-test/_headers dist/_headers; fi']);
    expect(build.env?.SITE).toBe("${{ inputs.site || 'test' }}");
  });

  it('also deploys the beta Worker in beta mode at the same commit (CIV-6011)', () => {
    const job = wf('vercel-daily-deploy.yml').jobs['cloudflare-beta'];
    expect(job.uses).toBe('./.github/workflows/cloudflare-site-test.yml');
    expect(job.with).toEqual({ site: 'beta', ref: '${{ needs.deploy.outputs.sha }}', report_only: true });
    const text = readFileSync('.github/workflows/cloudflare-site-test.yml', 'utf8');
    expect(text).toContain('echo "VITE_ATLAS_MODE=beta"');
    expect(text).toContain('WRANGLER_CONFIG=wrangler.beta.jsonc');
    const beta = readFileSync('workers/atlas-site-test/wrangler.beta.jsonc', 'utf8');
    expect(beta).toContain('"name": "atlas-site-beta"');
    expect(beta).not.toMatch(/"routes?"|custom_domain/);
  });
});
