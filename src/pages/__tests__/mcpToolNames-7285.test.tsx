// CIV-7285 (Ryan: "what if we only label like 5 of these then the rest show on hover u know"): the MCP tools chart names the
// two most-called tools and then the slowest, five in all, each beside its dot with no line; the others are named by their
// dot's popup.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ScatterPlot, { scatterLayout } from '../../components/charts/ScatterPlot';
import { toolsToName, type McpCallTotal } from '../../../shared/mcpCallLog';
import { MCP_TOOL_CHART_NAMES } from '../../../shared/mcpTesters';

const tool = (key: string, calls: number, averageMs: number): McpCallTotal => ({ key, calls, averageMs, errors: 0, badInput: 0, maxMs: averageMs });
// Made-up figures in the shape of the chart Ryan sent: one tool far busier, two far slower.
const TOOLS = [tool('frequency', 5000, 1200), tool('stops', 1400, 560), tool('agencies', 1200, 150), tool('now', 300, 2400),
  tool('standards', 280, 1900), tool('stop_now', 110, 990), tool('find', 650, 230), tool('rank', 540, 170)];
const NAMED = ['frequency', 'stops', 'now', 'standards', 'stop_now'];
const points = TOOLS.map(t => ({ key: t.key!, label: t.key!, x: t.calls, y: t.averageMs, sentence: `${t.calls} calls` }));

describe('which tools the chart names (CIV-7285)', () => {
  it('takes the two most-called, then the slowest, once each', () => {
    expect(toolsToName(TOOLS)).toEqual(NAMED);
    expect(toolsToName(TOOLS)).toHaveLength(MCP_TOOL_CHART_NAMES);
    expect(toolsToName(TOOLS.slice(0, 2))).toEqual(['frequency', 'stops']);
  });

  it('places each name beside its dot with no line, and names one fewer where two would collide', () => {
    for (const width of [880, 640, 326]) {
      const { labels } = scatterLayout(points, { width, height: 280, yMin: 0, xLog: true, labelDots: true, labelOnly: NAMED });
      expect([...labels!.keys()].every(k => NAMED.includes(String(k)))).toBe(true);
      expect([...labels!.values()].some(at => at.leader)).toBe(false);
    }
    const twins = [{ key: 'a', label: 'a_very_long_tool_name', x: 100, y: 500, sentence: '' }, { key: 'b', label: 'another_long_tool_name', x: 100, y: 500, sentence: '' }];
    const { labels } = scatterLayout(twins, { width: 200, height: 190, xLog: true, labelDots: true, labelOnly: ['a', 'b'] });
    expect(labels!.size).toBeLessThan(2);
  });

  it('the page asks the chart for those names alone', () => {
    expect(readFileSync(join(import.meta.dirname, '../mcp/McpCalls.tsx'), 'utf8')).toContain('labelOnly={toolsToName(shown)}');
  });
});

describe('a tool without a name (CIV-7285)', () => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  beforeEach(() => { HTMLElement.prototype.getBoundingClientRect = () => ({ width: 880, height: 280, top: 0, left: 0, right: 880, bottom: 280, x: 0, y: 0, toJSON: () => ({}) }); });
  afterEach(() => { HTMLElement.prototype.getBoundingClientRect = original; });

  it('is named by its dot\'s popup on hover, keyboard focus and tap', () => {
    render(<ScatterPlot label="Tools" xTitle="Calls" yTitle="Time" formatX={String} formatY={String} yMin={0} xLog labelDots labelOnly={NAMED} points={points} />);
    const drawn = () => [...document.querySelectorAll('svg text')].map(t => t.textContent);
    expect(drawn()).toContain('frequency');
    expect(drawn()).not.toContain('rank');
    expect(document.querySelector('svg polyline')).toBeNull();
    const dot = screen.getByRole('img', { name: /^rank:/ });
    for (const open of [fireEvent.mouseEnter, fireEvent.focus, fireEvent.click]) {
      open(dot);
      expect(screen.getByTestId('scatter-popup')).toHaveTextContent('rank 540 calls');
      fireEvent.blur(dot);
      expect(screen.queryByTestId('scatter-popup')).toBeNull();
    }
  });
});
