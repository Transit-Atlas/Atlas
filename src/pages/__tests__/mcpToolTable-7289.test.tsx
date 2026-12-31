// CIV-7289 (Ryan: "thi sleads to a popup panel instead of the tools page"; "should tool analytics be on the analytic page
// then"): on Analytics and Testing "All N tools" goes to the Tools page, and every tool's figures are a table under the chart for the
// page's days, most-called first.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Calls } from '../mcp/McpCalls';
import { TOOLS } from '../../../mcp/toolDefs';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';
import { MCP_TOOL_CHART_MIN_CALLS } from '../../../shared/mcpTesters';
import { SHOW_MORE_RESULTS_LABEL } from '../../../shared/noticeCopy';
import { MCP_TOOLS_SHOWN } from '../../../shared/rules/limits';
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
const draw = () => render(<MemoryRouter><Calls hostedOnly days={14} /></MemoryRouter>);

describe('the tools table on Analytics and Testing (CIV-7289)', () => {
  it('links "All N tools" to the Tools page and shows every tool of the page\'s days, most-called first', () => {
    draw();
    expect(screen.getByRole('link', { name: CL.allTools(TOOLS.length) })).toHaveAttribute('href', MCP_TOOLS_PATH);
    expect(screen.queryByRole('button', { name: CL.allTools(TOOLS.length) })).toBeNull();
    const table = screen.getByRole('table', { name: CL.tool });
    expect(within(table).getAllByRole('rowheader').map(c => c.textContent)).toEqual(['busy_fast', 'middle', 'quiet_slow']);
  });

  it('shows the most-called few, then the rest on "Show more results"', () => {
    inDays.push(...Array.from({ length: MCP_TOOLS_SHOWN }, (_, i) => group(`extra_${i}`, 1, 5)));
    draw();
    const rows = () => within(screen.getByRole('table', { name: CL.tool })).getAllByRole('rowheader').length;
    expect(rows()).toBe(MCP_TOOLS_SHOWN);
    fireEvent.click(screen.getByRole('button', { name: SHOW_MORE_RESULTS_LABEL }));
    expect(rows()).toBe(inDays.length);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has no empty table where no tool was called in the days', () => {
    inDays.length = 0;
    draw();
    expect(screen.queryByRole('table', { name: CL.tool })).toBeNull();
    expect(screen.getByRole('link', { name: CL.allTools(TOOLS.length) })).toBeInTheDocument();
  });
});
