import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import InlineList from '../InlineList';
import { failedFirst } from '../../../pages/mcp/McpLinksTable';
import { MCP_CALL_TOOLS_SHOWN } from '../../../../shared/mcpTesters';
import { MCP_DOCS } from '../../../../shared/mcpDocsCopy';

afterEach(cleanup);

// CIV-4616 (Ryan: "why is the tools one so skinny now idgi omfg"): items stay whole on one line, the list wraps only
// between them, and a minimum width keeps the column from going skinny again.
describe('InlineList (CIV-4616)', () => {
  it('keeps each item on one line, breaks only between items, and holds its minimum width', () => {
    const { container } = render(<InlineList minRem={16} items={[{ key: 'a', text: 'list_agencies (failed)' }, { key: 'b', text: 'route_history ×2' }]} />);
    const list = container.querySelector('[data-inline-list]') as HTMLElement;
    expect(list.style.minWidth).toBe('16rem');
    const items = [...list.querySelectorAll('span')];
    expect(items.map(s => s.className)).toEqual(['whitespace-nowrap', 'whitespace-nowrap']);
    expect(items.map(s => s.textContent)).toEqual(['list_agencies (failed),', 'route_history ×2']);
    expect(list.textContent).toBe('list_agencies (failed), route_history ×2');
  });
  it('is what the MCP call log\'s Tools column uses, with its minimum width', () => {
    const src = readFileSync(join(import.meta.dirname, '../../../pages/mcp/McpLinksTable.tsx'), 'utf8');
    const tools = src.slice(src.indexOf("key: 'tools'"), src.indexOf('\n', src.indexOf("key: 'tools'")));
    expect(tools).toMatch(/<InlineList minRem=\{CALL_TOOL_REM\}/);
    expect(Number(/const CALL_TOOL_REM = (\d+)/.exec(src)?.[1])).toBeGreaterThanOrEqual(16);
  });
});

// CIV-4819 (Ryan: "why not put tools the first 2 then +X more", then "first 3 actually the +x more after that").
describe('InlineList cut-off (CIV-4819)', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map(k => ({ key: k, text: k }));
  it('shows the first items, then "+X more" from the shared copy', () => {
    expect(MCP_CALL_TOOLS_SHOWN).toBe(3);
    const { container } = render(<InlineList limit={MCP_CALL_TOOLS_SHOWN} more={MCP_DOCS.testers.moreTools} items={items} />);
    expect(container.textContent).toBe('a, b, c, +2 more');
  });
  it('shows every item when there are no more than the cut-off', () => {
    const { container } = render(<InlineList limit={3} more={MCP_DOCS.testers.moreTools} items={items.slice(0, 3)} />);
    expect(container.textContent).toBe('a, b, c');
  });
  it('is how the MCP call log\'s Tools column cuts off, with the named constant and the shared words', () => {
    const src = readFileSync(join(import.meta.dirname, '../../../pages/mcp/McpLinksTable.tsx'), 'utf8');
    const tools = src.slice(src.indexOf("key: 'tools'"), src.indexOf('\n', src.indexOf("key: 'tools'")));
    expect(tools).toContain('limit={MCP_CALL_TOOLS_SHOWN} more={T.moreTools}');
    expect(tools).toContain('items={failedFirst(c.tools)');
    expect(failedFirst([{ t: 'a', failed: 0 }, { t: 'b', failed: 0 }, { t: 'c', failed: 0 }, { t: 'd', failed: 1 }]).map(x => x.t)).toEqual(['d', 'a', 'b', 'c']);
    expect(src).not.toMatch(/more`|' more'|"\+\$\{/);
  });
});
