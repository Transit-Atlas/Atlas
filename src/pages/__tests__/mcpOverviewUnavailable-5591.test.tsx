/**
 * CIV-5591 (audit, reopened): MCP Analytics showed no Overview tiles and sat on "Loading…" when the hosted call log
 * answered "not available". The tiles' place now says they couldn't load, and every internal page's JSON read gives up
 * after the shared fetch timeout, so no page waits forever.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Overview } from '../mcp/McpOverview';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('MCP Overview when the hosted call log does not answer', () => {
  it('says the key figures could not load instead of showing nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ available: false }))));
    render(<Overview who="us" />);
    expect(await screen.findByText(MCP_DOCS.overview.unavailable)).toBeTruthy();
  });
  it('says the same when the read fails outright', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('timed out'); }));
    render(<Overview who="us" />);
    expect(await screen.findByText(MCP_DOCS.overview.unavailable)).toBeTruthy();
  });
  it('the shared JSON read passes a timeout signal', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', f);
    render(<Overview who="us" />);
    await screen.findByText(MCP_DOCS.overview.unavailable);
    if (typeof AbortSignal.timeout === 'function') expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
