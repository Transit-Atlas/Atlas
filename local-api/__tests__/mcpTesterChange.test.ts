import { describe, expect, it } from 'vitest';
import { change } from '../mcp-testers';
import { MCP_TESTERS_CHANGE_HEADER } from '../../shared/mcpTesters';
import type { McpLinkChange } from '../../shared/mcpLinks';

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const PAGE = { [MCP_TESTERS_CHANGE_HEADER]: '1', origin: 'http://localhost:5182' };
const ask = (body: McpLinkChange, headers: Record<string, string> = PAGE) =>
  new Request('http://localhost:5001/api/mcp-testers', { method: 'POST', headers, body: JSON.stringify(body) });
const FAKE_LINK = `https://pilot.example/t/${'x'.repeat(32)}/mcp`;

// CIV-2202, CIV-4222, CIV-4237: the MCP page changes links through the local API; the admin token stays in that process.
describe('changing links through the local API', () => {
  it('makes a link of a kind and gives back only its name and link', async () => {
    const sent: Array<[string, unknown]> = [];
    const res = await change(ask({ action: 'make', name: 'Ada L', kind: 'agency' }), async (path, body) => {
      sent.push([path, body]);
      return reply(201, { name: 'Ada L', link: FAKE_LINK, note: 'Shown once.' });
    });
    expect(sent).toEqual([['/admin/testers', { name: 'Ada L', kind: 'agency', dailyCap: null }]]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Ada L', link: FAKE_LINK });
  });

  it('stops a link, with the name encoded in the path', async () => {
    const sent: string[] = [];
    const res = await change(ask({ action: 'stop', name: 'Ada/L' }), async path => { sent.push(path); return reply(200, { revoked: true }); });
    expect(sent).toEqual(['/admin/testers/Ada%2FL/revoke']);
    expect(await res.json()).toEqual({ revoked: true });
  });

  it('sends only the settings the page changed', async () => {
    const sent: Array<[string, unknown]> = [];
    const post = async (path: string, body?: unknown) => { sent.push([path, body]); return reply(200, { updated: true }); };
    await change(ask({ action: 'settings', name: 'a', kind: 'internal', dailyCap: null }), post);
    await change(ask({ action: 'settings', name: 'a', link: FAKE_LINK }), post);
    expect(sent).toEqual([['/admin/testers/a/settings', { kind: 'internal', dailyCap: null }], ['/admin/testers/a/settings', { link: FAKE_LINK }]]);
  });

  it('renames a link and adds and removes its rows', async () => {
    const sent: Array<[string, unknown, string | undefined]> = [];
    const send = async (path: string, body?: unknown, method?: 'POST' | 'DELETE') => {
      sent.push([path, body, method]);
      return reply(200, { renamed: true, added: true, removed: true });
    };
    expect(await (await change(ask({ action: 'rename', name: 'Old Name', to: 'new-name' }), send)).json()).toEqual({ updated: true });
    await change(ask({ action: 'addRow', name: 'new-name', city: 'Toronto (TTC)', kinds: ['live-now', 'live-past'] }), send);
    await change(ask({ action: 'removeRow', name: 'new-name', id: 7 }), send);
    expect(sent).toEqual([
      ['/admin/testers/Old%20Name/rename', { to: 'new-name' }, undefined],
      ['/admin/testers/new-name/rows', { city: 'Toronto (TTC)', kinds: ['live-now', 'live-past'] }, undefined],
      ['/admin/testers/new-name/rows/7', undefined, 'DELETE'],
    ]);
  });

  it('passes on the server’s refusal, such as a name already used', async () => {
    const res = await change(ask({ action: 'make', name: 'Ada', kind: 'tester' }), async () => reply(409, { error: 'A link named "Ada" already exists.' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'A link named "Ada" already exists.' });
  });

  it('refuses a change without the page’s header, or from another site, and never asks the server', async () => {
    let asked = 0;
    const post = async () => { asked++; return reply(201, { name: 'x', link: 'y' }); };
    expect((await change(ask({ action: 'make', name: 'Ada', kind: 'tester' }, { origin: 'http://localhost:5182' }), post)).status).toBe(403);
    expect((await change(ask({ action: 'make', name: 'Ada', kind: 'tester' }, { [MCP_TESTERS_CHANGE_HEADER]: '1', origin: 'https://evil.example' }), post)).status).toBe(403);
    expect(asked).toBe(0);
  });
});
