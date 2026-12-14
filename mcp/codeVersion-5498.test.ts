import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releaseOf, stampedVersion } from './toolDefs';
import { mcpCodeHash, type Git } from './versionCheck';

// CIV-5498: the version Atlas Studio reported stayed "0.33.8" across real MCP code changes, so the versions check couldn't
// tell builds apart. The version now carries a hash of the MCP's code, and any change to that code moves it.
const tree = (lines: string[]): Git => args => (args[0] === 'ls-tree' ? lines.join('\n') : '');
const base = ['100644 blob aaa\tmcp/tools.ts', '100644 blob bbb\tshared/x.ts', '100644 blob ccc\tmcp/tools.test.ts', '100644 blob ddd\tmcp/NOTES.md'];

describe('the MCP version moves with its code (CIV-5498)', () => {
  it('a change to a code file moves the hash; a test or a note does not', () => {
    const h = mcpCodeHash(tree(base));
    expect(h).toMatch(/^[0-9a-f]{40}$/);
    expect(mcpCodeHash(tree(base.map(l => l.replace('aaa', 'aa2'))))).not.toBe(h);
    expect(mcpCodeHash(tree(base.map(l => l.replace('ccc', 'cc2').replace('ddd', 'dd2'))))).toBe(h);
  });
  it('the version leads with the code hash, then the commit, and keeps its release part', () => {
    const v = stampedVersion('1a2b3c4d5e', '4d5e6f7a8b');
    expect(v).toBe(`${releaseOf(v)}+c.4d5e6f7.1a2b3c4`);
    expect(stampedVersion('1a2b3c4d5e', 'ffffffff')).not.toBe(v);
    expect(stampedVersion('1a2b3c4d5e')).toBe(`${releaseOf(v)}+1a2b3c4`);
  });
  it('the daily deploy gives the hosted Worker its code hash, and health reports it', () => {
    expect(readFileSync('.github/workflows/vercel-daily-deploy.yml', 'utf8')).toMatch(/--var "CODE_HASH:\$code_hash"/);
    expect(readFileSync('workers/atlas-mcp/src/index.ts', 'utf8')).toMatch(/code: env\.CODE_HASH \?\? null/);
  });
});
