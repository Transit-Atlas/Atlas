import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// CIV-6082 (Ryan, 2026-12-15, on Fleet's "No live positions": "not good wording lol"): a mode with nothing live reads "No data".
// A branch put the old words back once (CIV-6121), so nothing the app or the MCP says may use them again.
it('no page or MCP answer says "No live positions"', () => {
  const files = execFileSync('git', ['ls-files', 'src', 'shared', 'mcp'], { encoding: 'utf8' }).split('\n')
    .filter(f => /\.(tsx?|json|md)$/.test(f) && !/\.test\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter(f => /no live positions/i.test(readFileSync(f, 'utf8')))).toEqual([]);
});
