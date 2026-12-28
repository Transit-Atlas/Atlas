// CIV-7862: Cloudflare refuses GitHub's machines on the first address, so all 45 deploys checked kept the repo's number.
// Here, not in shared/: the site build type-checks shared/ and has no pipeline/, which hostedVersion reads the address through.
import { readFileSync } from 'node:fs';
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
