import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MCP_PILOT_ORIGIN } from '../../shared/mcpTesters';

// CIV-3258 (#1967; CIV-3111): the hosted MCP deploys in the site's daily deploy run, at the commit the atlas Deploy Hook
// builds, and nowhere else: no per-push deploy (it ran ahead of the daily site and skipped automation merges).
const root = join(import.meta.dirname, '../..');
const wf = readFileSync(join(root, '.github/workflows/vercel-daily-deploy.yml'), 'utf8');
const at = (s: string) => wf.indexOf(s);
/** A value as a literal inside a RegExp: every special character escaped, not just dots (CIV-4329). */
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

describe('the hosted MCP deploys with the site (CIV-3258)', () => {
  it("smoke-checks the address every link is built on (CIV-4245: one shared value, MCP_PILOT_ORIGIN)", () => {
    expect(wf).toMatch(new RegExp(`^  MCP_URL: ${escapeRegExp(MCP_PILOT_ORIGIN)}$`, 'm'));
  });

  it("the Worker's config serves that address and keeps workers.dev (CIV-4245)", () => {
    const cfg = readFileSync(join(root, 'workers/atlas-mcp/wrangler.jsonc'), 'utf8');
    expect(cfg).toContain(`{ "pattern": "${new URL(MCP_PILOT_ORIGIN).host}", "custom_domain": true }`);
    expect(cfg).toMatch(/"workers_dev": true/);
  });

  it('has no per-push MCP deploy workflow', () => {
    expect(existsSync(join(root, '.github/workflows/mcp-deploy.yml'))).toBe(false);
  });

  it('deploys the MCP Worker in the daily run, after the atlas hook, at the commit read straight after it', () => {
    expect(at('Call the atlas Deploy Hook')).toBeGreaterThan(-1);
    expect(at('Note main\'s commit the site builds')).toBeGreaterThan(at('Call the atlas Deploy Hook'));
    expect(at('Deploy the MCP Worker')).toBeGreaterThan(at('Note main\'s commit the site builds'));
    expect(wf).toMatch(/ref: \$\{\{ steps\.site\.outputs\.sha \}\}/);
    expect(wf).toMatch(/BUILD_SHA: \$\{\{ steps\.site\.outputs\.sha \}\}/);
    expect(wf).toMatch(/wrangler@[\d.]+ deploy -c wrangler\.jsonc/);
  });

  it('smoke-checks the MCP', () => {
    expect(wf).toMatch(/- name: Smoke check the live MCP/);
  });

  // CIV-7579: the log said "The hosted MCP, atlas-live-read and the site all run <sha>" while www had stayed on the old commit.
  it('never says what the site runs without asking it', () => {
    expect(wf).not.toMatch(/echo .*the site.* runs? /i);
    expect(wf).not.toContain('stands in for it');
  });

  it('asks every address once the site, beta and the MCP are out, and holds nothing up', () => {
    const job = wf.slice(at('\n  what-runs:'), at('\n  mcp-files:'));
    expect(job).toContain('needs: [deploy, cloudflare-live, cloudflare-beta, worker-routes]');
    expect(job).toContain('if: ${{ !cancelled() &&');
    expect(job).toContain('run: npx tsx scripts/ops/deployed-commits.ts --sha "$SITE_SHA"');
    expect(job).toMatch(/^ {4}continue-on-error: true$/m);
    // CIV-7700: no commit handed over from another job, which GitHub reads as outside code with the shared cache in reach.
    expect(job).toContain('uses: actions/checkout@');
    expect(job).not.toMatch(/^\s+ref:/m);
  });

  it('the failure reporter judges the beta hook by its own outcome, without failing the deploy', () => {
    expect(wf).toContain('id: beta');
    // The step must fail when the hook does: a swallowed failure would leave its outcome "success".
    expect(wf).toMatch(/curl -fsS -X POST "\$HOOK" .*\|\| \{ echo "::error::.*; exit 1; \}/);
    expect(wf).toContain("BETA_OUTCOME: ${{ needs.deploy.outputs.beta }}");
    expect(wf).toContain('      beta: ${{ steps.beta.outcome }}\n');
    const reporter = wf.slice(at('Report a failed daily deploy'));
    expect(reporter).toContain('[ "$BETA_OUTCOME" = "failure" ]');
    expect(reporter).toContain('[ "$JOB_STATUS" = "success" ] && [ -z "$soft_failed" ]');
  });

  it("the MCP steps don't run after a failed atlas hook (no always() on them)", () => {
    const mcp = wf.slice(at('Checkout the site\'s commit'), at('Say the MCP deploy failed'));
    expect(mcp).not.toMatch(/always\(\)/);
  });
});

// CIV-3490 (Ryan, 2026-11-30, picked 1): atlas-live-read redeploys in the same daily run, so it never needs a hand deploy.
describe('atlas-live-read deploys with the site (CIV-3490)', () => {
  it('deploys the Worker after the checkout of the site commit, from its own folder', () => {
    expect(at('Deploy the atlas-live-read Worker')).toBeGreaterThan(at('Checkout the site\'s commit'));
    expect(wf).toMatch(/working-directory: workers\/atlas-live-read\n(?:\s+env:\n\s+BUILD_SHA: .*\n)?\s+run: npx --yes wrangler@[\d.]+ deploy -c wrangler\.jsonc( --var "BUILD_SHA:\$BUILD_SHA")?\n/);
  });

  it('still deploys after a failed MCP deploy, but only once the token check passed', () => {
    expect(at('Deploy the atlas-live-read Worker')).toBeGreaterThan(at('Say the MCP deploy failed'));
    // CIV-3658: its own type check gates the deploy, and that check runs only once the token check passed (and not on a
    // check_only hand run, CIV-3832, which deploys nothing).
    expect(wf).toMatch(/if: \$\{\{ !cancelled\(\) && !inputs\.check_only && steps\.cloudflare\.outcome == 'success' \}\}/);
    expect(wf).toMatch(/if: \$\{\{ !cancelled\(\) && steps\.liveread_types\.outcome == 'success' \}\}/);
  });

  it('both Workers use one wrangler version', () => {
    expect(new Set(wf.match(/wrangler@[\d.]+/g)).size).toBe(1);
  });
});
