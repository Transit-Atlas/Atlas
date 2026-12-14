import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJsonWithRetry } from '../fetchJsonRetry';

// CIV-5603: the shared JSON fetch keeps both old loops' behaviour: a not-ok response or a thrown error is retried
// (the delay sees the response, or none after a throw), a 404 under missingOk returns null at once, null after the last try.
const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

describe('fetchJsonWithRetry', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('retries not-ok and thrown tries, passing the response to the delay', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const replies: Array<() => Promise<Response>> = [async () => res(503), async () => { throw new Error('down'); }, async () => res(200, { ok: 1 })];
    vi.stubGlobal('fetch', vi.fn(() => replies.shift()!()));
    const seen: Array<[number, number | undefined]> = [];
    const out = await fetchJsonWithRetry('u', { retries: 5, delayMs: (i, r) => { seen.push([i, r?.status]); return 0; } });
    expect(out).toEqual({ ok: 1 });
    expect(seen).toEqual([[0, 503], [1, undefined]]);
    expect(console.warn).toHaveBeenCalledWith('fetch u not ok 503, retry 1');
  });

  it('returns null at once on a 404 under missingOk, and null after the last try otherwise', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async () => res(404));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchJsonWithRetry('u', { retries: 5, missingOk: true, delayMs: () => 0 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await fetchJsonWithRetry('u', { retries: 3, delayMs: () => 0 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
