// CIV-7862: Cloudflare refuses GitHub's machines on the first address, so all 45 deploys checked kept the repo's number.
// Here, not in shared/: the site build type-checks shared/ and has no pipeline/, which hostedVersion reads the address through.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { deployVersion } from './deployVersion';
import { hostedVersion } from './hostedVersion';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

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
  it("a deploy that couldn't read the live number fails at its end, before the step that reports a failed deploy", () => {
    expect(src('./deploy-version.ts')).toMatch(/if \(!hosted\) \{[^}]*\}[^}]*appendFileSync\(process\.env\.GITHUB_OUTPUT, 'version_unread=true\\n'\)/);
    // Unread, it prints nothing and the Worker keeps its number: the repo's may be lower, and a later deploy would use one twice.
    expect(src('./deploy-version.ts')).toContain("console.log(hosted ? deployVersion(code, hosted) : '')");
    expect(src('./deploy-version.ts')).toContain('await readMcpHealth(() => hostedVersion(');
    const yml = src('../.github/workflows/vercel-daily-deploy.yml');
    expect(yml).toContain('version=(--var "MCP_VERSION:$mcp_version"); [ -n "$mcp_version" ] || version=(--keep-vars)');
    expect(yml).toMatch(/wrangler@[\d.]+ deploy -c wrangler\.jsonc --var "BUILD_SHA:\$BUILD_SHA" --var "CODE_HASH:\$code_hash" "\$\{version\[@\]\}"/);
    expect(yml).toMatch(/- name: Deploy the MCP Worker\n {8}id: mcpdeploy\n/);
    const fails = yml.indexOf("steps.mcpdeploy.outputs.version_unread == 'true' }}");
    expect(yml.slice(fails, fails + 400)).toContain('exit 1');
    expect(fails).toBeGreaterThan(yml.indexOf('- name: Deploy the Live recorder when its files changed'));
    expect(fails).toBeLessThan(yml.indexOf('- name: Report a failed daily deploy'));
  });
});
