// CIV-7289 (Ryan: "thi sleads to a popup panel instead of the tools page"; "should tool analytics be on the analytic page
// then"): on Analytics "All N tools" goes to the Tools page, and every tool's figures are a table under the chart for the
// page's days, most-called first. Testing keeps the popup.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Calls } from '../mcp/McpCalls';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';
import { MCP_TOOL_CHART_MIN_CALLS } from '../../../shared/mcpTesters';
import { MCP_TOOLS_PATH } from '../../../shared/rules/paths';

const group = (tool: string, calls: number, ms: number) => ({ client: 'claude-ai', tool, version: null, calls, errors: 0, badInput: 0, totalMs: calls * ms, maxMs: ms });
// All time has a tool that the page's days don't, so the table must be reading the days.
const inDays = [group('quiet_slow', MCP_TOOL_CHART_MIN_CALLS - 1, 900), group('busy_fast', 40, 10), group('middle', 12, 100)];
const allTime = [...inDays, group('long_ago', 500, 50)];

vi.mock('../../hooks/useFetchJson', () => ({
  useFetchJson: (url: string | null) => ({
    state: 'ready', readAt: null, retry: () => {},
    data: url?.includes('since=') ? { hosted: inDays, local: null, since: '2026-12-10T05:00:00.000Z' } : { hosted: allTime, local: null },
  }),
}));

const CL = MCP_DOCS.calls;
const draw = (toolsOnPage: boolean) => render(<MemoryRouter><Calls hostedOnly days={14} toolsOnPage={toolsOnPage} /></MemoryRouter>);

describe('the tools table on Analytics (CIV-7289)', () => {
  it('links "All N tools" to the Tools page and shows every tool of the page\'s days, most-called first', () => {
    draw(true);
    expect(screen.getByRole('link', { name: CL.allTools(inDays.length) })).toHaveAttribute('href', MCP_TOOLS_PATH);
    expect(screen.queryByRole('button', { name: CL.allTools(inDays.length) })).toBeNull();
    const table = screen.getByRole('table', { name: CL.tool });
    expect(within(table).getAllByRole('rowheader').map(c => c.textContent)).toEqual(['busy_fast', 'middle', 'quiet_slow']);
  });

  it('leaves Testing with its popup and no table on the page', () => {
    draw(false);
    expect(screen.queryByRole('table', { name: CL.tool })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: CL.allTools(inDays.length) }));
    expect(within(screen.getByRole('dialog')).getByRole('table', { name: CL.tool })).toBeInTheDocument();
  });
});
