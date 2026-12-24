import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addressBlocked, addressHashOf, FAILED_BLOCK_MS, noteFailedAttempt } from './addressLimit';

// A per-address limit on attempts with a link that does not work: only refusals count, a good link is looked up first and
// always answered (assistants call for many people from shared addresses), and the raw address is never a key or stored.
const requestWithAddress = (address: string | null) => new Request('https://mcp.test/t/x/mcp', { headers: address ? { 'CF-Connecting-IP': address } : {} });

describe('per-address failed-attempt limit', () => {
  it('hashes the caller address to 16 hex and uses no raw address', async () => {
    const hash = await addressHashOf(requestWithAddress('203.0.113.7'));
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hash).not.toContain('203');
    expect(await addressHashOf(requestWithAddress('203.0.113.7'))).toBe(hash);
    expect(await addressHashOf(requestWithAddress('203.0.113.8'))).not.toBe(hash);
    expect(await addressHashOf(requestWithAddress('203.0.113.7'), 'secret')).not.toBe(hash);
    expect(await addressHashOf(requestWithAddress(null))).toBeNull();
    expect(await addressHashOf(requestWithAddress('  '))).toBeNull();
  });

  it('counts only failed attempts, blocks at the limit for the window, then clears', async () => {
    const keys: string[] = [];
    let calls = 0;
    const env = { TESTER_LIMIT: { limit: async ({ key }: { key: string }) => { keys.push(key); calls++; return { success: calls <= 2 }; } } } as unknown as { TESTER_LIMIT: RateLimit };
    const key = 'link:test-block-window';
    const t0 = Date.UTC(2026, 11, 13, 20, 0, 0);
    await noteFailedAttempt(env, key, t0);
    expect(addressBlocked(key, t0)).toBe(false);
    await noteFailedAttempt(env, key, t0);
    expect(addressBlocked(key, t0)).toBe(false);
    // The third failure is the one the binding turns away; from here the address is blocked without counting again.
    await noteFailedAttempt(env, key, t0);
    expect(keys).toEqual([key, key, key]);
    expect(addressBlocked(key, t0)).toBe(true);
    expect(addressBlocked(key, t0 + FAILED_BLOCK_MS - 1)).toBe(true);
    expect(addressBlocked(key, t0 + FAILED_BLOCK_MS)).toBe(false);
    expect(addressBlocked('link:never-failed', t0)).toBe(false);
  });

  it('never blocks or throws when no limiter is bound', async () => {
    const key = 'link:no-limiter-bound';
    await noteFailedAttempt({}, key);
    expect(addressBlocked(key)).toBe(false);
  });

  it('the limit is read only once a link is refused, so a good link or admin token is never turned away by it', () => {
    const src = readFileSync(join(import.meta.dirname, 'index.ts'), 'utf8');
    const lookup = src.indexOf('testerFor(token, env)');
    const refusal = src.indexOf('const refused = async');
    expect(lookup).toBeGreaterThan(-1);
    expect(refusal).toBeGreaterThan(lookup);
    expect(src.match(/addressBlocked\(/g)).toHaveLength(1);
    expect(src.indexOf('addressBlocked(linkKey)')).toBeGreaterThan(refusal);
    expect(src.match(/noteFailedAttempt\(env/g)).toHaveLength(1);
    expect(src.indexOf('noteFailedAttempt(env, linkKey)')).toBeGreaterThan(refusal);
    expect(src).not.toMatch(/CF-Connecting-IP/);
  });
});
