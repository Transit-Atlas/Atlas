// CIV-4923: "Make link" on the MCP page answered "Not found": the local API dev server passed headers but not the body,
// so the link change reached its handler empty. This makes a link through the same path: a real HTTP POST to a Node
// server that turns it into a fetch Request as api-dev-server.ts does, then the MCP links handler.
import { createServer, type Server } from 'http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { devFetchRequest } from '../devRequest';
import { change } from '../mcp-testers';
import { MCP_TESTERS_API_URL, MCP_TESTERS_CHANGE_HEADER } from '../../shared/mcpTesters';

const FAKE_LINK = `https://pilot.example/t/${'x'.repeat(32)}/mcp`;
const sent: Array<[string, unknown]> = [];
let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const request = await devFetchRequest(req, port);
    const response = await change(request, async (path, body) => {
      sent.push([path, body]);
      return new Response(JSON.stringify({ name: 'Copilot trial', link: FAKE_LINK }), { status: 201 });
    });
    res.writeHead(response.status, { 'Content-Type': 'application/json' });
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  port = (server.address() as { port: number }).port;
});
afterAll(() => new Promise<void>(r => server.close(() => r())));

describe('the local API dev server passes a POST body through (CIV-4923)', () => {
  it('makes a link from the page\'s own request', async () => {
    const res = await fetch(`http://127.0.0.1:${port}${MCP_TESTERS_API_URL}`, {
      method: 'POST',
      headers: { [MCP_TESTERS_CHANGE_HEADER]: '1', 'Content-Type': 'application/json', origin: 'http://localhost:5182' },
      body: JSON.stringify({ action: 'make', name: 'Copilot trial', kind: 'internal' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Copilot trial', link: FAKE_LINK });
    expect(sent).toEqual([['/admin/testers', { name: 'Copilot trial', kind: 'internal', dailyCap: null }]]);
  });

  it('leaves a GET without a body', async () => {
    const req = Object.assign((async function* () {})(), { method: 'GET', url: '/api/x?y=1', headers: { a: 'b' } });
    const request = await devFetchRequest(req as never, 5001);
    expect(request.method).toBe('GET');
    expect(request.body).toBeNull();
    expect(request.url).toBe('http://localhost:5001/api/x?y=1');
  });
});
