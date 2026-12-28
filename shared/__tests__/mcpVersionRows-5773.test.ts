// CIV-5773 (Ryan: "we still have the same versionmultiple times omfg"; picked: the last 5 versions, then "Show all
// versions"): one row per version from hosted calls only, builds folded in, newest first; the deploy bumps the number
// when new MCP code ships under it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareVersionsNewestFirst, hostedVersionRows, type McpCallGroup } from '../mcpCallLog';
import { MCP_PILOT_ORIGIN } from '../mcpTesters';
import { MCP_VERSIONS_SHOWN } from '../rules/limits';
import { deployVersion } from '../../mcp/deployVersion';
import { hostedVersion } from '../../mcp/hostedVersion';
import { SERVER_VERSION, stampedVersion } from '../../mcp/toolDefs';

const g = (version: string | null, calls: number): McpCallGroup => ({ client: 'claude-ai', tool: 'route_frequency', version, calls, errors: 0, badInput: 0, totalMs: calls * 100, maxMs: 300 });
const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the versions table (CIV-5773)', () => {
  const rows = hostedVersionRows([g('0.33.8', 2), g('0.33.8+eca491f', 5), g('0.33.8+e81c011', 1), g('0.33.10+c.1234567.abcdef0', 4), g('0.33.7+4d8a2dd', 9), g(null, 3)], { '0.33.8+eca491f': '2026-12-12', '0.33.8+e81c011': '2026-12-13' });
  it('one row per version, its builds inside, newest version first and calls before tracking last', () => {
    expect(rows.map(r => r.key)).toEqual(['0.33.10', '0.33.8', '0.33.7', null]);
    const v = rows[1];
    expect(v.calls).toBe(8);
    expect(v.builds.map(b => b.key)).toEqual(['0.33.8+e81c011', '0.33.8+eca491f', '0.33.8']);
    expect(v.built).toBe('2026-12-13');
  });
  it('compares by each number, not as text', () => {
    expect(['0.9.0', '0.33.8', '0.33.10', '1.0.0'].sort(compareVersionsNewestFirst)).toEqual(['1.0.0', '0.33.10', '0.33.8', '0.9.0']);
  });
  it('the page shows the latest few, links to the rest, keeps the date on one line, and reads hosted calls only', () => {
    expect(MCP_VERSIONS_SHOWN).toBe(5);
    const page = src('../../src/pages/mcp/McpCalls.tsx');
    expect(page).toMatch(/versions\.slice\(0, MCP_VERSIONS_SHOWN\)/);
    expect(page).toContain('CL.showAllVersions');
    expect(page).toMatch(/key: 'built'[^\n]*whitespace-nowrap/);
    // The local test log never reaches the versions table: it is built from res.hosted alone.
    expect(page).toMatch(/const hostedGroups = \(res\.hosted \?\? \[\]\)/);
    expect(page).toMatch(/hostedVersionRows\(hostedGroups,/);
    expect(page).not.toMatch(/callTotals\(groups, 'version'\)/);
  });
});

describe('the deploy bumps the version for new MCP code (CIV-5773)', () => {
  it('same code keeps the hosted number; new code takes the next patch; a repo bump wins', () => {
    expect(deployVersion('aaa', { version: '0.33.8', code: 'aaa' }, '0.33.8')).toBe('0.33.8');
    expect(deployVersion('bbb', { version: '0.33.8', code: 'aaa' }, '0.33.8')).toBe('0.33.9');
    expect(deployVersion('ccc', { version: '0.33.9', code: 'bbb' }, '0.33.8')).toBe('0.33.10');
    expect(deployVersion('ccc', { version: '0.33.9', code: 'bbb' }, '0.34.0')).toBe('0.34.0');
    // A Worker from before this change gives no version: its number was the repo's.
    expect(deployVersion('bbb', { version: null, code: 'aaa' }, '0.33.8')).toBe('0.33.9');
    expect(deployVersion('bbb', null, '0.33.8')).toBe('0.33.8');
  });
  // CIV-7862: Cloudflare refuses GitHub's machines on the first address, so all 45 deploys checked kept the repo's number.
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
    expect(src('../../mcp/deploy-version.ts')).toMatch(/could not be read \(\$\{unreachable\.join/);
  });
  it("a deploy that couldn't read the live number fails at its end, before the step that reports a failed deploy", () => {
    expect(src('../../mcp/deploy-version.ts')).toMatch(/if \(!hosted\) \{[^}]*\}[^}]*appendFileSync\(process\.env\.GITHUB_OUTPUT, 'version_unread=true\\n'\)/);
    // Unread, it prints nothing and the Worker keeps its number: the repo's may be lower, and a later deploy would use one twice.
    expect(src('../../mcp/deploy-version.ts')).toContain("console.log(hosted ? deployVersion(code, hosted) : '')");
    expect(src('../../mcp/deploy-version.ts')).toContain('await readMcpHealth(() => hostedVersion(');
    const yml = src('../../.github/workflows/vercel-daily-deploy.yml');
    expect(yml).toContain('version=(--var "MCP_VERSION:$mcp_version"); [ -n "$mcp_version" ] || version=(--keep-vars)');
    expect(yml).toMatch(/wrangler@[\d.]+ deploy -c wrangler\.jsonc --var "BUILD_SHA:\$BUILD_SHA" --var "CODE_HASH:\$code_hash" "\$\{version\[@\]\}"/);
    expect(yml).toMatch(/- name: Deploy the MCP Worker\n {8}id: mcpdeploy\n/);
    const fails = yml.indexOf("steps.mcpdeploy.outputs.version_unread == 'true' }}");
    expect(yml.slice(fails, fails + 400)).toContain('exit 1');
    expect(fails).toBeGreaterThan(yml.indexOf('- name: Deploy the Live recorder when its files changed'));
    expect(fails).toBeLessThan(yml.indexOf('- name: Report a failed daily deploy'));
  });
  it('the Worker reports the deployed number, and the daily deploy passes it', () => {
    expect(stampedVersion('eca491f00', null, '0.33.9')).toBe('0.33.9+eca491f');
    expect(stampedVersion('eca491f00')).toBe(`${SERVER_VERSION}+eca491f`);
    expect(src('../../.github/workflows/vercel-daily-deploy.yml')).toMatch(/--var "MCP_VERSION:\$mcp_version"/);
    expect(src('../../workers/atlas-mcp/src/index.ts')).not.toMatch(/stampedVersion\(env\.BUILD_SHA(, env\.CODE_HASH)?\)/);
  });
});
