// CIV-5210: the R2 retry loops are one helper (withR2Retries) and the hidden-routes write is one helper (writeHiddenRoutes).
// These pin the behaviour each copy had: retry a passing fault up to 4 tries with 0.5/1/2 s waits, throw anything else at
// once, read a missing key as null, page a listing; and merge, filter and log the hidden-routes file as both callers did.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { putStoredJson } from '../compressedFiles.js';
import { getR2Client, r2Get, r2GetArchive, r2ListObjects, r2Put, withR2Retries } from '../r2.js';
import { HIDDEN_ROUTES_KEY, writeHiddenRoutes } from '../hiddenRoutesWrite.js';
import type { HiddenRouteRecord, HiddenRoutesFile } from '../hiddenRoutes.js';

const passing = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
const missing = () => Object.assign(new Error('missing'), { name: 'NoSuchKey' });

/** Runs `run` with fake timers, letting every retry wait pass, and returns its settled outcome. */
async function settle<T>(run: () => Promise<T>): Promise<{ value?: T; error?: unknown; waitedMs: number }> {
  vi.useFakeTimers();
  try {
    const start = Date.now();
    const p = run().then(value => ({ value }), error => ({ error }));
    await vi.runAllTimersAsync();
    return { ...(await p), waitedMs: Date.now() - start };
  } finally {
    vi.useRealTimers();
  }
}

describe('withR2Retries (CIV-5210)', () => {
  it('retries a passing fault and returns the first success', async () => {
    let tries = 0;
    const out = await settle(() => withR2Retries(async () => { if (++tries < 3) throw passing(); return 'ok'; }));
    expect(out.value).toBe('ok');
    expect(tries).toBe(3);
  });

  it('gives up after 4 tries with the last error, waiting 0.5, 1 and 2 s between them', async () => {
    const at: number[] = [];
    const out = await settle(() => { const start = Date.now(); return withR2Retries(async () => { at.push(Date.now() - start); throw passing(); }); });
    expect(at).toEqual([0, 500, 1500, 3500]);
    expect((out.error as Error).message).toBe('socket hang up');
    expect(out.waitedMs).toBe(3500);
  });

  it('throws any other error at once', async () => {
    let tries = 0;
    const out = await settle(() => withR2Retries(async () => { tries++; throw new Error('AccessDenied'); }));
    expect(tries).toBe(1);
    expect((out.error as Error).message).toBe('AccessDenied');
  });
});

describe('R2 calls through withR2Retries (CIV-5210)', () => {
  let send: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv('R2_ACCOUNT_ID', 'test-account');
    vi.stubEnv('R2_ACCESS_KEY_ID', 'test-access-key');
    vi.stubEnv('R2_SECRET_ACCESS_KEY', 'test-secret-key');
    vi.stubEnv('R2_BUCKET_NAME', 'test-bucket');
    vi.stubEnv('R2_ARCHIVE_BUCKET_NAME', 'test-archive');
    vi.stubEnv('R2_PUBLIC_URL', 'https://data.example');
    vi.stubEnv('ATLAS_NO_WRITE', '');
    send = vi.spyOn(getR2Client(), 'send');
  });
  afterEach(() => {
    send.mockRestore();
    vi.unstubAllEnvs();
  });

  it('a read returns null for a missing key without retrying, and retries a passing fault', async () => {
    send.mockRejectedValueOnce(missing());
    expect((await settle(() => r2GetArchive('a.json'))).value).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    send.mockRejectedValueOnce(passing()).mockResolvedValueOnce({ Body: { transformToString: async () => 'text' } } as never);
    expect((await settle(() => r2GetArchive('a.json'))).value).toBe('text');
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('a file sent compressed names its encoding, and reads back as the text it was (CIV-7760)', async () => {
    vi.stubEnv('ATLAS_STORE_COMPRESSED', '1');
    send.mockResolvedValueOnce({} as never);
    await settle(() => putStoredJson('atlas/x.json', '{"name":"Montréal"}'));
    const { input } = send.mock.calls[0][0] as { input: { Body: Buffer; ContentEncoding?: string } };
    expect(input.ContentEncoding).toBe('br');
    send.mockResolvedValueOnce({ ContentEncoding: input.ContentEncoding, Body: { transformToByteArray: async () => input.Body, transformToString: async () => input.Body.toString('utf8') } } as never);
    expect((await settle(() => r2Get('atlas/x.json'))).value).toBe('{"name":"Montréal"}');
  });

  it('a put retries a passing fault and sends the same object again', async () => {
    send.mockRejectedValueOnce(passing()).mockResolvedValueOnce({} as never);
    const out = await settle(() => r2Put('atlas/x.json', '{}'));
    expect(out.value).toBe('https://data.example/atlas/x.json');
    const inputs = send.mock.calls.map(([c]) => (c as { input: Record<string, unknown> }).input);
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
  });

  it('a listing retries one page and keeps paging', async () => {
    send
      .mockResolvedValueOnce({ Contents: [{ Key: 'a', Size: 1 }], IsTruncated: true, NextContinuationToken: 't' } as never)
      .mockRejectedValueOnce(passing())
      .mockResolvedValueOnce({ Contents: [{ Key: 'b', Size: 2 }], IsTruncated: false } as never);
    const out = await settle(() => r2ListObjects('p/'));
    expect(out.value?.map(o => o.key)).toEqual(['a', 'b']);
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe('writeHiddenRoutes (CIV-5210)', () => {
  const route = (agencySlug: string, short: string): HiddenRouteRecord =>
    ({ key: `${agencySlug}::${short}`, agencySlug, agencyName: agencySlug, region: null, routeShortName: short } as unknown as HiddenRouteRecord);

  it('merges the updates into the stored file, keeping only public agencies', async () => {
    const stored: HiddenRoutesFile = { routes: [route('old', '1'), route('gone', '2'), route('upd', '3')] } as unknown as HiddenRoutesFile;
    const puts: Array<[string, string]> = [];
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await writeHiddenRoutes([{ agencySlug: 'upd', routes: [route('upd', '4')] }], [{ slug: 'old', shows: 'public' }, { slug: 'upd', shows: 'public' }, { slug: 'gone', shows: 'public', staged: true }], {
      get: async key => (key === HIDDEN_ROUTES_KEY ? JSON.stringify(stored) : null),
      put: async (key, body) => { puts.push([key, body]); },
    });
    log.mockRestore();
    expect(puts).toHaveLength(1);
    expect(puts[0][0]).toBe('atlas/hidden-routes.json');
    expect((JSON.parse(puts[0][1]) as HiddenRoutesFile).routes.map(r => r.key).sort()).toEqual(['old::1', 'upd::4']);
  });

  it('warns and goes on when the write fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(writeHiddenRoutes([], [], { get: async () => null, put: async () => { throw new Error('boom'); } })).resolves.toBeUndefined();
    expect(warn.mock.calls[0][0]).toContain('hidden-routes.json write failed — boom');
    warn.mockRestore();
  });
});
