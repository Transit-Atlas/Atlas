import { describe, expect, it } from 'vitest';
import type { PMTiles } from 'pmtiles';
import { getZxyWithRetry } from '../pmtilesRead';

// CIV-5602: the shared tile read keeps each old copy's behaviour: retries + 1 tries, a non-transient error thrown at
// once when a filter is set, every error retried when not, and a timeout per try.
const failing = (messages: string[], then: unknown = { data: new ArrayBuffer(1) }) => {
  let calls = 0;
  const pm = { getZxy: async () => { const m = messages[calls++]; if (m !== undefined) throw new Error(m); return then; } } as unknown as PMTiles;
  return { pm, calls: () => calls };
};

describe('getZxyWithRetry', () => {
  it('retries every error when no filter is set, up to retries + 1 tries', async () => {
    const { pm, calls } = failing(['a', 'b', 'c', 'd']);
    await expect(getZxyWithRetry(pm, 1, 0, 0, { retries: 3, delayMs: () => 0 })).rejects.toThrow('d');
    expect(calls()).toBe(4);
    const ok = failing(['a', 'b']);
    await expect(getZxyWithRetry(ok.pm, 1, 0, 0, { retries: 3, delayMs: () => 0 })).resolves.toBeTruthy();
    expect(ok.calls()).toBe(3);
  });

  it('throws a non-transient error at once when a filter is set', async () => {
    const { pm, calls } = failing(['Bad response code: 429', 'Bad response code: 404']);
    const isTransient = (m: string) => /Bad response code: (429|5\d\d)/.test(m);
    await expect(getZxyWithRetry(pm, 1, 0, 0, { retries: 5, isTransient, delayMs: () => 0 })).rejects.toThrow('404');
    expect(calls()).toBe(2);
  });

  it('fails a try after timeoutMs', async () => {
    const pm = { getZxy: () => new Promise(() => {}) } as unknown as PMTiles;
    await expect(getZxyWithRetry(pm, 1, 0, 0, { retries: 0, timeoutMs: 5, delayMs: () => 0 })).rejects.toThrow('PMTiles request timeout after 5ms');
  });
});
