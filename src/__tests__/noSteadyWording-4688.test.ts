import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS_METHOD_TEXT } from '../../mcp/docsMethods.generated';

// CIV-4688 (Ryan, 2026-12-11, picked 1: "1 and next?"): the branch rule on the Docs page and in the MCP says "consistently",
// never "steady" or "steadily" (his wording rule, 2026-10-27: "\"steady\" should not be used - consistent is better").
// Code names (STEADY_STREAM_MAX_MINUTES and the like) and comments are not on screen; only the texts readers see are read.
const ROOT = join(__dirname, '..', '..');
const STEADY = /\bstead(y|ily)\b/i;
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
/** The string literals in a file (quoted and template), without its comments. */
const literals = (src: string) => (src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').match(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g) ?? []);

describe('no "steady" in the Docs page or the MCP texts (CIV-4688)', () => {
  it('the Docs method text the MCP serves', () => {
    for (const [key, text] of Object.entries(DOCS_METHOD_TEXT)) expect([key, STEADY.test(text)]).toEqual([key, false]);
  });
  it('the Docs page and the MCP tool texts', () => {
    for (const f of ['src/pages/AboutDocsPage.tsx', 'mcp/tools.ts', 'mcp/toolDefs.ts']) {
      const hits = literals(read(f)).filter(s => STEADY.test(s));
      expect([f, hits]).toEqual([f, []]);
    }
  });
  it('the MCP README', () => {
    expect(STEADY.test(read('mcp/README.md'))).toBe(false);
  });
});
