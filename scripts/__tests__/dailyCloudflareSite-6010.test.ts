import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// CIV-6010: the daily deploy also builds the Cloudflare copy of the site at the site's commit, beside Vercel.
type Step = { name?: string; id?: string; if?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; 'continue-on-error'?: string };
type Wf = { on: Record<string, { inputs?: Record<string, unknown> } | null>; jobs: Record<string, { needs?: string; if?: string; uses?: string; with?: Record<string, unknown>; secrets?: string; steps?: Step[] }> };
const wf = (f: string) => load(readFileSync(`.github/workflows/${f}`, 'utf8')) as Wf;

describe('the daily deploy keeps the Cloudflare copy on main (CIV-6010)', () => {
  it('calls the test-copy workflow at the site commit after the deploy, never on a check-only run, warning only', () => {
    const job = wf('vercel-daily-deploy.yml').jobs['cloudflare-site'];
    expect(job.needs).toBe('deploy');
    expect(job.uses).toBe('./.github/workflows/cloudflare-site-test.yml');
    expect(job.with).toEqual({ ref: '${{ needs.deploy.outputs.sha }}', report_only: true });
    expect(job.if).toContain('!inputs.check_only');
    expect(job.secrets).toBe('inherit');
  });

  it('the test-copy workflow builds the commit it is given and stamps that commit, failing a hand run on any difference', () => {
    const test = wf('cloudflare-site-test.yml');
    expect(Object.keys(test.on.workflow_call?.inputs ?? {})).toEqual(['site', 'ref', 'report_only']);
    const steps = test.jobs.deploy.steps!;
    expect(steps[0].with?.ref).toBe('${{ inputs.ref || github.sha }}');
    const text = readFileSync('.github/workflows/cloudflare-site-test.yml', 'utf8');
    expect(text).not.toContain('$GITHUB_SHA');
    expect(text.match(/\$SITE_SHA/g)?.length).toBeGreaterThanOrEqual(2);
    for (const id of ['deploy', 'check', 'compare']) expect(steps.find(s => s.id === id)?.['continue-on-error']).toBe('${{ inputs.report_only == true }}');
    expect(steps.find(s => s.id === 'compare')?.run).toContain('scripts/ops/site-compare.ts');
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
