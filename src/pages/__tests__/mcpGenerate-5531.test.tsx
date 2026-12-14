import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import McpGeneratePage from '../McpGeneratePage';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';
import { MCP_DAILY_CAP_BY_KIND } from '../../../shared/mcpTesters';
import { MCP_LINK_KINDS } from '../../../shared/mcpLinks';

// CIV-5531 (Ryan: "is this missing any options too"; "Keep in mind those limits are defaults only and can be changed for all
// 3 tiers"): Generate has the dialog's Automated toggle and Extra access, and Calls a day fills from the kind but takes any value.
const T = MCP_DOCS.testers;
let posts: Record<string, unknown>[] = [];
beforeEach(() => {
  posts = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    if (body) posts.push(body);
    const reply = body?.action === 'make' ? { link: 'https://example.test/mcp/x' } : { updated: true };
    return new Response(JSON.stringify(reply), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const page = () => render(<MemoryRouter><McpGeneratePage /></MemoryRouter>);
const cap = () => screen.getByRole('spinbutton', { name: T.settings.dailyCap }) as HTMLInputElement;
const pickKind = (k: typeof MCP_LINK_KINDS[number]) => fireEvent.click(within(screen.getByRole('group', { name: T.kind })).getByRole('button', { name: T.kinds[k] }));

describe('Generate page options (CIV-5531)', () => {
  it('fills Calls a day from each kind\'s default, and takes a custom value for every kind', async () => {
    page();
    for (const k of MCP_LINK_KINDS) {
      pickKind(k);
      expect(cap().value).toBe(MCP_DAILY_CAP_BY_KIND[k] == null ? '' : String(MCP_DAILY_CAP_BY_KIND[k]));
      fireEvent.change(screen.getByRole('textbox', { name: T.newLink.name }), { target: { value: `link ${k}` } });
      fireEvent.change(cap(), { target: { value: '1234' } });
      fireEvent.click(screen.getByRole('button', { name: T.newLink.make }));
      await waitFor(() => expect(posts.some(p => p.action === 'make' && p.name === `link ${k}`)).toBe(true));
      expect(posts.find(p => p.name === `link ${k}`)).toMatchObject({ kind: k, dailyCap: 1234 });
    }
  });

  it('saves Automated and an Extra access row on the new link', async () => {
    page();
    fireEvent.change(screen.getByRole('textbox', { name: T.newLink.name }), { target: { value: 'sim' } });
    fireEvent.click(screen.getByRole('switch', { name: T.automated }));
    fireEvent.change(screen.getByRole('textbox', { name: T.rows.city }), { target: { value: 'Toronto' } });
    fireEvent.click(screen.getByRole('switch', { name: T.rows.dataKinds.schedules }));
    fireEvent.click(screen.getByRole('button', { name: T.newLink.make }));
    await waitFor(() => expect(posts.length).toBe(3));
    expect(posts).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'settings', name: 'sim', automated: true }),
      expect.objectContaining({ action: 'addRow', name: 'sim', city: 'Toronto', kinds: ['schedules'] }),
    ]));
  });
});
