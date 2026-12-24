import { describe, expect, it } from 'vitest';
import { linkToken, tokenVia } from './linkToken';

const T = 'abcdefghijklmnopqrstuvwxyz012345';
const read = (path: string, headers: Record<string, string> = {}) => {
  const url = new URL(`https://mcp.example${path}`);
  return linkToken(new Request(url, { method: 'POST', headers }), url);
};

describe('tester token from a link (CIV-1854: Copilot Studio documents header keys)', () => {
  it('reads the private link path', () => expect(read(`/t/${T}/mcp`)).toBe(T));
  it('reads a bearer header or an X-Api-Key header on /mcp', () => {
    expect(read('/mcp', { Authorization: `Bearer ${T}` })).toBe(T);
    expect(read('/mcp', { 'X-Api-Key': T })).toBe(T);
  });
  it('no longer reads a ?key= query (CIV-5856)', () => {
    expect(read(`/mcp?key=${T}`)).toBe('');
    expect(read(`/mcp?key=${T}`, { 'X-Api-Key': T })).toBe(T);
  });
  it('turns away /mcp with no token or a malformed one', () => {
    expect(read('/mcp')).toBe('');
    expect(read('/mcp?key=short')).toBe('');
    expect(read('/t/bad token/mcp')).toBe('');
  });
  it('names the way the token arrived, never the token (CIV-5856)', () => {
    const via = (path: string, headers: Record<string, string> = {}) => {
      const url = new URL(`https://mcp.example${path}`);
      return tokenVia(new Request(url, { method: 'POST', headers }), url);
    };
    expect(via(`/t/${T}/mcp`)).toBe('path');
    expect(via(`/t/${T}/mcp?key=${T}`)).toBe('path');
    expect(via('/mcp', { Authorization: `Bearer ${T}` })).toBe('header');
    expect(via('/mcp', { 'X-Api-Key': T })).toBe('header');
  });
  it('leaves other paths alone', () => {
    expect(read('/health')).toBeUndefined();
    expect(read('/admin/testers')).toBeUndefined();
  });
});
