import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { getR2Client, IMMUTABLE_CACHE_CONTROL, isRetryableR2Error, privateLiveBucketName, r2ObjectHeaders, r2PutFile } from '../r2.js';
import { takeRefused } from '../../src/test/noRealStorage.js';

function connectAggregateError(codes: string[]): AggregateError {
  const children = codes.map(code => Object.assign(new Error(`connect ${code}`), { code }));
  const err = new AggregateError(children, '');
  return Object.assign(err, { code: codes[0], name: 'TimeoutError' });
}

describe('isRetryableR2Error', () => {
  it('retries plain errors matched by message', () => {
    expect(isRetryableR2Error(new Error('ETIMEDOUT'))).toBe(true);
    expect(isRetryableR2Error(new Error('socket hang up'))).toBe(true);
    expect(isRetryableR2Error(Object.assign(new Error('connect EADDRNOTAVAIL'), { code: 'EADDRNOTAVAIL' }))).toBe(true);
    expect(isRetryableR2Error(new Error('NoSuchKey'))).toBe(false);
  });

  it('retries a 429 or any 5xx by status, not a 4xx like 403 (CIV-5857)', () => {
    const withStatus = (n: number) => Object.assign(new Error('x'), { $metadata: { httpStatusCode: n } });
    expect(isRetryableR2Error(withStatus(429))).toBe(true);
    expect(isRetryableR2Error(withStatus(503))).toBe(true);
    expect(isRetryableR2Error(withStatus(403))).toBe(false);
  });

  it('retries an AggregateError with an empty message but a retryable code/name', () => {
    // Shape produced by Node's internalConnectMultiple on dual-stack timeout —
    // .message is '' and the signal lives on .code/.name instead (2026-07-20, 2026-07-27 outages).
    const err = connectAggregateError(['ETIMEDOUT']);
    expect(err.message).toBe('');
    expect(isRetryableR2Error(err)).toBe(true);
  });

  it('retries when only the IPv6 branch reports ENETUNREACH', () => {
    const err = Object.assign(new AggregateError(
      [Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' })],
      ''
    ), { code: undefined, name: 'AggregateError' });
    expect(isRetryableR2Error(err)).toBe(true);
  });

  it('retries R2 server faults such as InternalError', () => {
    const internal = Object.assign(new Error('We encountered an internal error. Please try again.'), { name: 'InternalError', $metadata: { httpStatusCode: 500 } });
    expect(isRetryableR2Error(internal)).toBe(true);
    expect(isRetryableR2Error(Object.assign(new Error('unavailable'), { $metadata: { httpStatusCode: 503 } }))).toBe(true);
    expect(isRetryableR2Error(Object.assign(new Error('Access Denied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } }))).toBe(false);
  });

  it('does not retry a genuine non-network error', () => {
    expect(isRetryableR2Error(new TypeError('Cannot read properties of undefined'))).toBe(false);
  });

  it('handles null/non-error input safely', () => {
    expect(isRetryableR2Error(null)).toBe(false);
    expect(isRetryableR2Error('random string')).toBe(false);
  });
});

describe('getR2Client', () => {
  it('reuses the configured client for repeated archive operations', () => {
    vi.stubEnv('R2_ACCOUNT_ID', 'test-account');
    vi.stubEnv('R2_ACCESS_KEY_ID', 'test-access-key');
    vi.stubEnv('R2_SECRET_ACCESS_KEY', 'test-secret-key');

    expect(getR2Client()).toBe(getR2Client());

    vi.unstubAllEnvs();
  });
});

describe('release object Cache-Control (#840)', () => {
  it('adds Cache-Control only when asked', () => {
    expect(r2ObjectHeaders('application/json')).toEqual({ ContentType: 'application/json' });
    expect(r2ObjectHeaders('application/json', { contentEncoding: 'br' })).toEqual({ ContentType: 'application/json', ContentEncoding: 'br' });
    expect(r2ObjectHeaders('application/octet-stream', { cacheControl: IMMUTABLE_CACHE_CONTROL }))
      .toEqual({ ContentType: 'application/octet-stream', CacheControl: 'public, max-age=31536000, immutable' });
  });

  it('r2PutFile sends the Cache-Control on the object it uploads', async () => {
    vi.stubEnv('R2_ACCOUNT_ID', 'test-account');
    vi.stubEnv('R2_ACCESS_KEY_ID', 'test-access-key');
    vi.stubEnv('R2_SECRET_ACCESS_KEY', 'test-secret-key');
    vi.stubEnv('R2_BUCKET_NAME', 'test-bucket');
    vi.stubEnv('R2_PUBLIC_URL', 'https://data.example');
    const send = vi.spyOn(getR2Client(), 'send').mockResolvedValue({} as never);
    const dir = mkdtempSync(join(tmpdir(), 'atlas-r2-test-'));
    try {
      const file = join(dir, 'atlas.pmtiles');
      writeFileSync(file, 'tiles');
      await r2PutFile('atlas/releases/r1/atlas.pmtiles', file, 'application/octet-stream', { cacheControl: IMMUTABLE_CACHE_CONTROL });
      await r2PutFile('atlas/releases/r1/agencies/ttc.json', file, 'application/json');
      const inputs = send.mock.calls.map(([command]) => (command as { input: Record<string, unknown> }).input);
      expect(inputs[0]).toMatchObject({ Key: 'atlas/releases/r1/atlas.pmtiles', CacheControl: IMMUTABLE_CACHE_CONTROL });
      expect(inputs[1].CacheControl).toBeUndefined();
    } finally {
      send.mockRestore();
      rmSync(dir, { recursive: true, force: true });
      vi.unstubAllEnvs();
    }
  });
});

describe('privateLiveBucketName (CIV-2988)', () => {
  const withEnv = (env: Record<string, string | undefined>, run: () => void) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v as string);
    try { run(); } finally { vi.unstubAllEnvs(); }
  };

  it('returns the private bucket when the public one is named and different', () => {
    withEnv({ MCP_LIVE_BUCKET: 'atlas-mcp-live', R2_BUCKET_NAME: 'atlas' }, () => {
      expect(privateLiveBucketName()).toBe('atlas-mcp-live');
    });
  });

  it('refuses the public bucket', () => {
    withEnv({ MCP_LIVE_BUCKET: 'atlas', R2_BUCKET_NAME: 'atlas' }, () => {
      expect(() => privateLiveBucketName()).toThrow(/is the public bucket; refusing/);
    });
  });

  it('refuses when it cannot tell, because R2_BUCKET_NAME is unset', () => {
    withEnv({ MCP_LIVE_BUCKET: 'atlas', R2_BUCKET_NAME: '' }, () => {
      expect(() => privateLiveBucketName()).toThrow(/R2_BUCKET_NAME/);
    });
  });

  it('refuses when MCP_LIVE_BUCKET is unset', () => {
    withEnv({ MCP_LIVE_BUCKET: '', R2_BUCKET_NAME: 'atlas' }, () => {
      expect(() => privateLiveBucketName()).toThrow(/MCP_LIVE_BUCKET/);
    });
    expect(takeRefused()).toEqual(['MCP_LIVE_BUCKET asked for']); // the missing name is what this checks (CIV-7888)
  });
});
