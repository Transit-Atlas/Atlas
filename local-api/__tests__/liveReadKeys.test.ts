import { describe, expect, it } from 'vitest';
import { liveReadKeys } from '../privateBucket';

// #1928: the private Live bucket's own read-only token. CIV-4288: R2_RO_* is never used; the Live buckets refuse it.
describe('liveReadKeys', () => {
  it('uses the Live bucket token when both of its values are set', () => {
    expect(liveReadKeys({ R2_LIVE_READ_ACCESS_KEY_ID: 'live', R2_LIVE_READ_SECRET_ACCESS_KEY: 'ls', R2_RO_ACCESS_KEY_ID: 'ro', R2_RO_SECRET_ACCESS_KEY: 'rs' })).toEqual({ accessKeyId: 'live', secretAccessKey: 'ls' });
  });
  it('gives no keys (so the reader throws NO_READ_KEYS) when the Live token is unset or half set, even with R2_RO_* set', () => {
    expect(liveReadKeys({ R2_RO_ACCESS_KEY_ID: 'ro', R2_RO_SECRET_ACCESS_KEY: 'rs' })).toEqual({});
    expect(liveReadKeys({ R2_LIVE_READ_ACCESS_KEY_ID: 'live', R2_RO_ACCESS_KEY_ID: 'ro', R2_RO_SECRET_ACCESS_KEY: 'rs' })).toEqual({});
  });
});
