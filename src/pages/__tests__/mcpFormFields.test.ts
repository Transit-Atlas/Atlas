import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Ryan, on /internal/mcp/generate: "This is too narrow lol": Generate is as wide as the MCP page it belongs to, and the MCP
// pages' text boxes use the one shared form field (FORM_FIELD in styles.ts), sized by where they sit, never a copy.
const PAGES = join(__dirname, '..');
// CIV-5532: and the MCP pages' parts in src/pages/mcp/.
const mcpPages = [...readdirSync(PAGES).filter(f => /^Mcp.*\.tsx$/.test(f)), ...readdirSync(join(PAGES, 'mcp')).map(f => join('mcp', f))];
describe('MCP pages share their width and form fields', () => {
  // The width is McpPageLayout's, one for every MCP page (mcpPageLayout.test.ts).
  it('no MCP page types its own text-box style', () => {
    const copies = mcpPages.filter(f => /rounded-md border border-\[var\(--border-primary\)\] bg-\[var\(--bg-primary\)\] px-3 py-1\.5/.test(readFileSync(join(PAGES, f), 'utf8')));
    expect(copies).toEqual([]);
  });
});
