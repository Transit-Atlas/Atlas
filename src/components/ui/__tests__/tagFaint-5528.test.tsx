// CIV-5528 (Ryan picked 2: "a smsaller pill even like these are huge and ugly"): the MCP links table's Automated marker is the shared Tag's
// faint size: small, pale, no border.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import Tag from '../Tag';

describe('the faint tag (CIV-5528)', () => {
  it('has no border and stays at text-xs', () => {
    const html = renderToStaticMarkup(<Tag size="faint">Automated</Tag>);
    expect(html).not.toMatch(/\bborder\b/);
    expect(html).toMatch(/text-xs/);
  });
  it('the MCP links table uses it, not a page-made pill', () => {
    const src = readFileSync(join(__dirname, '../../../pages/mcp/McpLinksTable.tsx'), 'utf8');
    expect(src).toMatch(/<Tag size="faint"[^>]*>\{T\.automated\}<\/Tag>/);
  });
});
