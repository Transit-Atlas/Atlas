import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-4443: the feed URL check is a hand-run, read-only probe in a public repo: no secrets, no writes, an artifact only when
// the run asks for one (kept 3 days), and the
// URL input reaches the shell only through an environment variable (never pasted into the script, where it could run code).
const wf = readFileSync('.github/workflows/feed-url-check.yml', 'utf8');
const code = wf.split('\n').filter(line => !line.trim().startsWith('#')).join('\n');
const indent = (line: string) => line.length - line.trimStart().length;
/** A key's block: the lines under its line, up to the next line indented no deeper (read line by line, no backtracking regex). */
function inputBlock(key: string): string[] {
  const lines = code.split('\n');
  const at = lines.findIndex(line => line.trim() === `${key}:`);
  if (at < 0) return [];
  const block: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && indent(line) <= indent(lines[at])) break;
    block.push(line.trim());
  }
  return block;
}

describe('feed URL check workflow (CIV-4443)', () => {
  it('runs only by hand', () => {
    const on = code.slice(code.indexOf('\non:'), code.indexOf('\npermissions:'));
    expect(on).toMatch(/workflow_dispatch:/);
    expect(on).not.toMatch(/\b(push|schedule|pull_request|workflow_run|issues):/);
  });
  it('holds no secrets and writes nothing', () => {
    expect(code).not.toMatch(/secrets\./);
    expect(code).toMatch(/contents: read/);
    expect(code).not.toMatch(/contents: write|git (commit|push)|wrangler|\br2\b/i);
  });
  it('keeps the file only when asked, for 3 days', () => {
    expect(inputBlock('upload')).toContain('default: false');
    const step = code.slice(code.indexOf('upload-artifact') - 200);
    expect(step).toMatch(/if: inputs\.upload/);
    expect(step).toMatch(/retention-days: 3/);
    expect(code.match(/upload-artifact/g)).toHaveLength(1);
  });
  it('passes the URL through the environment only', () => {
    // Every expression in the file is the one env line handing the URL over; none sits in a run script.
    const exprLines = code.split('\n').filter(line => line.includes('${{'));
    expect(exprLines.length).toBeGreaterThan(0);
    for (const line of exprLines) expect(line.trim()).toBe('FEED_URL: ${{ inputs.url }}');
  });
});
