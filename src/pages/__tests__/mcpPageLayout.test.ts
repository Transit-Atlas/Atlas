import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Ryan: "this page is so chaotic right now" … "Why not make a page for Users and Analytrics", and earlier (CIV-4978) "the titles
// here are in different places": every MCP page uses the one MCP layout (one width, the same side menu), never its own.
const PAGES = join(__dirname, '..');
describe('every MCP page uses McpPageLayout', () => {
  it('no MCP page sets up its own docs layout', () => {
    const pages = readdirSync(PAGES).filter(f => /^Mcp.*Page\.tsx$/.test(f));
    expect(pages.length).toBeGreaterThanOrEqual(6);
    for (const f of pages) {
      const src = readFileSync(join(PAGES, f), 'utf8');
      expect([f, /<McpPageLayout\b/.test(src)]).toEqual([f, true]);
      expect([f, /DocsPageLayout/.test(src)]).toEqual([f, false]);
    }
  });
});
