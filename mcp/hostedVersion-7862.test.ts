// CIV-7862: Cloudflare refuses GitHub's machines on the first address, so all 45 deploys checked kept the repo's number.
// Here, not in shared/: the site build type-checks shared/ and has no pipeline/, which hostedVersion reads the address through.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { deployVersion } from './deployVersion';
import { hostedVersion } from './hostedVersion';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const yml = src('../.github/workflows/vercel-daily-deploy.yml');

describe("the daily deploy reads the live MCP's version (CIV-7862)", () => {
  it("the hosted number is read from the MCP's second address when the first refuses, and a refusal at both says why", async () => {
    const answers = (first: number, second: number) => async (url: string) => {
      const status = url.startsWith(`${MCP_PILOT_ORIGIN}/`) ? first : second;
      return { ok: status === 200, status, json: async () => ({ version: '0.33.81', code: 'aaa' }) };
    };
    let why: string[] = [];
    const hosted = await hostedVersion(why, answers(403, 200));
    expect(hosted).toEqual({ version: '0.33.81', code: 'aaa' });
    expect(deployVersion('bbb', hosted, '0.33.80')).toBe('0.33.82');
    expect(why).toEqual([`${new URL(MCP_PILOT_ORIGIN).host}: HTTP 403`]);
    expect(await hostedVersion(why = [], answers(403, 429))).toBeNull();
    expect(why).toEqual([`${new URL(MCP_PILOT_ORIGIN).host}: HTTP 403`, expect.stringMatching(/workers\.dev: HTTP 429$/)]);
    expect(src('./deploy-version.ts')).toMatch(/could not be read \(\$\{unreachable\.join/);
  });
  it("unread, the Worker keeps its number, with the code that number was given to, so the next deploy that reads it raises it (CIV-7868)", async () => {
    // It prints nothing: the repo's number may be lower, and a later deploy would use one twice.
    expect(src('./deploy-version.ts')).toContain("console.log(hosted ? deployVersion(code, hosted) : '')");
    expect(src('./deploy-version.ts')).toContain('await readMcpHealth(() => hostedVersion(');
    expect(yml).toMatch(/version=\(--var "MCP_VERSION:\$mcp_version" --var "MCP_VERSION_CODE:\$code_hash"\)\n\s+if \[ -z "\$mcp_version" \]; then\n\s+version=\(--keep-vars\)\n\s+echo "version_unread=true" >> "\$GITHUB_OUTPUT"\n\s+fi\n/);
    expect(yml).toMatch(/wrangler@[\d.]+ deploy -c wrangler\.jsonc --var "BUILD_SHA:\$BUILD_SHA" --var "CODE_HASH:\$code_hash" "\$\{version\[@\]\}"/);
    expect(src('../workers/atlas-mcp/src/index.ts').match(/version: stampedVersion\(null, null, env\.MCP_VERSION\), versionCode: env\.MCP_VERSION_CODE \?\? null/g)).toHaveLength(2);
    const health = (body: object) => hostedVersion([], async () => ({ ok: true, status: 200, json: async () => body }));
    // The code moved from aaa to bbb while the number couldn't be read.
    const kept = await health({ version: '0.33.81', code: 'bbb', versionCode: 'aaa' });
    expect(deployVersion('bbb', kept, '0.33.80')).toBe('0.33.82');
    expect(deployVersion('aaa', kept, '0.33.80')).toBe('0.33.81');
    // A Worker from before this change.
    expect(deployVersion('aaa', await health({ version: '0.33.81', code: 'aaa', versionCode: null }), '0.33.80')).toBe('0.33.81');
  });
});

describe('an unread version opens the failure issue without holding the waiting map release (CIV-7868)', () => {
  const steps = (load(yml) as { jobs: Record<string, { steps: Array<{ name?: string; env?: Record<string, string>; run?: string }> }> }).jobs.deploy.steps;
  const report = steps.find(s => s.name === 'Report a failed daily deploy')!;
  /** The report step as the workflow has it, with a stand-in `gh` that prints what it was asked to do. */
  const run = (env: Record<string, string>, open = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'report-'));
    try {
      writeFileSync(join(dir, 'gh'), `#!/bin/bash\ncase "$1 $2" in "issue list") echo "${open}";; api*) echo "$FAILED_STEPS";; *) echo "$@";; esac\n`, { mode: 0o755 });
      return spawnSync('bash', ['-ec', report.run!], { encoding: 'utf8', timeout: 20_000, env: { PATH: `${dir}:${process.env.PATH}`, JOB_STATUS: 'success', BETA_OUTCOME: 'success', ONDEMAND_OUTCOME: 'success', VERSION_UNREAD: 'false', RUN_URL: 'https://example.test/run', FAILED_STEPS: '', ...env } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  it('no step fails the run over it, so it ends green, which is what the waiting release needs', () => {
    expect(steps.filter(s => /version_unread/.test(JSON.stringify(s))).map(s => s.name)).toEqual(['Deploy the MCP Worker', 'Report a failed daily deploy']);
    expect(report.env!.VERSION_UNREAD).toBe("${{ steps.mcpdeploy.outcome == 'success' && steps.mcpdeploy.outputs.version_unread }}");
    expect(src('../.github/workflows/publish-pending-release.yml')).toContain("github.event.workflow_run.conclusion == 'success'");
  });
  it('the issue opens and names it, stays open while it lasts, and closes once it is read', () => {
    expect(run({ VERSION_UNREAD: 'true' }).stdout).toMatch(/^issue create --title Daily deploy failed[\s\S]*Read the live MCP's version/);
    expect(run({ VERSION_UNREAD: 'true' }, '7').stdout).toMatch(/^issue comment 7 [\s\S]*Read the live MCP's version/);
    expect(run({}, '7').stdout).toMatch(/^issue close 7 /);
    expect(run({}).stdout).toBe('');
  });
  it('a real failure is still named, alone or beside it', () => {
    const both = run({ JOB_STATUS: 'failure', VERSION_UNREAD: 'true', FAILED_STEPS: '- Smoke check the live MCP' }).stdout;
    expect(both).toContain('- Smoke check the live MCP');
    expect(both).toContain("- Read the live MCP's version");
    expect(run({ JOB_STATUS: 'failure', FAILED_STEPS: '- Smoke check the live MCP' }).stdout).not.toContain("Read the live MCP's version");
  });
});
