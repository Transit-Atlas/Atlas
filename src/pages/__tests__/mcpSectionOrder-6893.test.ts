// CIV-6893 (Ryan, of the MCP Testing page's Usage section: "why is the most useful thing at the very bottom too lol"): Usage is
// the first section on Testing and Analytics, and each page's sections run in the shared order (SECTIONS), which its side menu
// already follows.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SECTIONS } from '../mcp/mcpShared';

const pageSections = (page: string) =>
  [...readFileSync(new URL(`../${page}.tsx`, import.meta.url), 'utf8').matchAll(/<Section id="([^"]+)"/g)].map(m => m[1]);

describe.each(['McpTestingPage', 'McpAnalyticsPage'])('%s section order (CIV-6893)', page => {
  it('opens with Usage and follows the shared order', () => {
    const ids = pageSections(page);
    expect(ids[0]).toBe('mcp-usage');
    expect(ids).toEqual(SECTIONS.map(s => s.id as string).filter(id => ids.includes(id)));
  });
});
