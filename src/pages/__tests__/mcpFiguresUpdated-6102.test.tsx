/**
 * CIV-6102: the MCP pages that show figures say when they were read, in the side menu (the shared "Updated …" line
 * through McpPageLayout), from the time each section's read landed. No read is added or timed differently: the
 * sections already read their figures; reporting only stamps when that read completed.
 */
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import McpPageLayout from '../McpPageLayout';
import { Usage } from '../mcp/McpUsage';
import { recentDateTimeText } from '../../../shared/dateText';

const READ_AT = '2026-12-15T14:05:00.000Z';

describe('the MCP menu says when the figures were read (CIV-6102)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows the shared "Updated …" line under the menu sections', () => {
    const { container, rerender } = render(
      <McpPageLayout page="/internal/mcp/analytics" items={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} figuresReadAt={READ_AT}>
        <h1>Analytics</h1>
      </McpPageLayout>,
    );
    const line = container.querySelector('[data-contents-updated]');
    expect(line?.textContent).toBe(`Updated ${recentDateTimeText(READ_AT)}.`);
    expect(line?.className).toMatch(/hidden/);
    expect(line?.className).toMatch(/lg:block/);

    rerender(
      <McpPageLayout page="/internal/mcp/analytics" items={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]}>
        <h1>Analytics</h1>
      </McpPageLayout>,
    );
    expect(container.querySelector('[data-contents-updated]')).toBeNull();
  });

  it('a figures section reports when its read landed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      available: true,
      days: [{ date: '2026-12-14', calls: 3, questions: 2 }],
      complete: true,
    }))));
    const onReadAt = vi.fn();
    const before = Date.now();
    // CIV-6102: sections report through McpPageLayout, so pages pass them no reporting prop.
    render(
      <McpPageLayout page="/internal/mcp/analytics" items={[{ id: 'a', label: 'A' }]} onFiguresRead={onReadAt}>
        <Usage />
      </McpPageLayout>,
    );
    await waitFor(() => expect(onReadAt).toHaveBeenCalled());
    const reported = onReadAt.mock.calls[0][0] as string;
    expect(Number.isNaN(Date.parse(reported))).toBe(false);
    expect(Date.parse(reported)).toBeGreaterThanOrEqual(before);
  });
});
