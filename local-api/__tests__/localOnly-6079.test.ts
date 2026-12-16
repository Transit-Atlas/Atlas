/** CIV-6079: the local API answers this Mac only, on reads as well as changes. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_TESTERS_CHANGE_HEADER } from '../../shared/mcpTesters';
import analytics from '../analytics';
import { isLocalRequest, LOCAL_API_HOST } from '../localOnly';
import testers, { change } from '../mcp-testers';

const h = (o: Record<string, string>) => isLocalRequest(new Map(Object.entries(o)) as unknown as Headers);
const ELSEWHERE = { origin: 'https://elsewhere.example' };

describe('the local API is for this Mac only (CIV-6079)', () => {
  it('answers local pages and scripts', () => {
    expect(h({})).toBe(true);
    expect(h({ host: 'localhost:5001' })).toBe(true);
    expect(h({ host: '127.0.0.1:5001', origin: 'http://localhost:5182', 'sec-fetch-site': 'same-origin' })).toBe(true);
    expect(h({ host: '[::1]:5001', origin: 'http://[::1]:5294' })).toBe(true);
  });

  it('refuses every other origin, name and cross-site read', () => {
    expect(h(ELSEWHERE)).toBe(false);
    expect(h({ origin: 'null' })).toBe(false);
    expect(h({ origin: 'http://localhost.elsewhere.example' })).toBe(false);
    expect(h({ host: 'elsewhere.example:5001' })).toBe(false);
    expect(h({ host: '192.168.1.20:5001' })).toBe(false);
    expect(h({ host: 'localhost:5001', 'sec-fetch-site': 'cross-site' })).toBe(false);
  });

  it('refuses the sensitive reads the same way, and a change that names no origin', async () => {
    const read = (path: string) => new Request(`http://localhost:5001${path}`, { headers: ELSEWHERE });
    expect((await testers.fetch(read('/api/mcp-testers'))).status).toBe(403);
    expect((await testers.fetch(read('/api/mcp-testers?calls=1'))).status).toBe(403);
    expect((await analytics.fetch(read('/api/analytics'))).status).toBe(403);
    const post = new Request('http://localhost:5001/api/mcp-testers', { method: 'POST', headers: { [MCP_TESTERS_CHANGE_HEADER]: '1' }, body: '{}' });
    expect((await change(post, () => { throw new Error('never sent'); })).status).toBe(403);
  });

  it('the server listens on this Mac only, checks every request and sends no CORS header', () => {
    const server = readFileSync(resolve('api-dev-server.ts'), 'utf8');
    expect(LOCAL_API_HOST).toBe('127.0.0.1');
    expect(server).toContain('.listen(API_PORT, LOCAL_API_HOST,');
    expect(server).toContain('if (!isLocalRequest(');
    expect(server).not.toMatch(/Access-Control-Allow/i);
    expect(readFileSync(resolve('vite.config.ts'), 'utf8')).toContain(`target: \`http://${LOCAL_API_HOST}:`);
  });
});
