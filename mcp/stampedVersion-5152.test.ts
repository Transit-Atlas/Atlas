import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releaseOf, SERVER_VERSION, stampedVersion } from './toolDefs';

// CIV-5152: the version a server reports carries the commit it runs, so a test round proves which code answered.
describe('the stamped server version (CIV-5152)', () => {
  it('adds the short commit to the version, or gives the bare version with none', () => {
    expect(stampedVersion('1a2b3c4d5e6f')).toBe(`${SERVER_VERSION}+1a2b3c4`);
    expect(stampedVersion(undefined)).toBe(SERVER_VERSION);
    expect(stampedVersion(null)).toBe(SERVER_VERSION);
  });

  it('reads a stamped version back as its release, as the TEST-LOG version rule counts', () => {
    expect(releaseOf('0.33.8+1a2b3c4')).toBe('0.33.8');
    expect(releaseOf('0.33.8')).toBe('0.33.8');
  });

  // CIV-7282: branches that each raised the number clashed on that line at every merge, and the deploy raises it anyway (CIV-5773).
  it('no branch raises the version number: the daily deploy does', () => {
    const deliberateJump = /^\d+\.\d+\.0$/;
    expect(SERVER_VERSION === '0.33.80' || deliberateJump.test(SERVER_VERSION), `SERVER_VERSION is ${SERVER_VERSION}: put main's number back; the daily deploy raises it. A deliberate jump ends in .0, such as 0.34.0.`).toBe(true);
  });

  it('the hosted MCP reports and logs the deployed commit (BUILD_SHA), and the Mac MCP its own', () => {
    const worker = readFileSync('workers/atlas-mcp/src/index.ts', 'utf8');
    expect(worker).toContain('initializeResult(params?.protocolVersion, stampedVersion(env.BUILD_SHA, env.CODE_HASH, env.MCP_VERSION), INSTRUCTIONS)');
    expect(worker.match(/info\.version, stampedVersion\(env\.BUILD_SHA, env\.CODE_HASH, env\.MCP_VERSION\), text\.length, run\.cold, run\.colo, run\.check, run\.via\)\.run\(\)/g)).toHaveLength(2);
    expect(worker).not.toMatch(/\bSERVER_VERSION\b/);
    expect(readFileSync('mcp/atlas-mcp.ts', 'utf8')).toContain('const macVersion = tools.stampedVersion(macBuild, mcpCodeHash());');
  });
});
