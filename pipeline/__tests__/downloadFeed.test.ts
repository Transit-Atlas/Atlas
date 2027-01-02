import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { downloadFeedBuffer, secondTryLine, type SecondTry } from '../downloadFeed.js';
import { FEED_DOWNLOAD_MAX_BYTES } from '../feedSizeLimits.js';

vi.mock('node:child_process', async original => ({ ...await original<typeof import('node:child_process')>(), execFileSync: vi.fn() }));
import { pickFeedSource } from '../feedPeek.js';

const url = 'https://127.0.0.1:1/feed.zip';

// Demand-driven (highWaterMark 0): the source is pulled only when the body is actually read, never at construction.
function chunkedResponse(chunks: string[], onCancel?: () => void): Response {
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(new TextEncoder().encode(chunks[index++]));
      else controller.close();
    },
    cancel() { onCancel?.(); },
  }, { highWaterMark: 0 });
  return new Response(stream, { status: 200 });
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.mocked(execFileSync).mockReset(); });

describe('downloadFeedBuffer size limit', () => {
  it('reads a feed under the limit unchanged', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => chunkedResponse(['PK', 'zip-bytes'])));
    expect((await downloadFeedBuffer(url, { maxBytes: 100 })).toString()).toBe('PKzip-bytes');
  });

  it('stops the download as it streams once the limit is passed', async () => {
    const cancelled = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => chunkedResponse(['123456', '789012'], cancelled)));
    await expect(downloadFeedBuffer(url, { maxBytes: 10 })).rejects.toThrow(/feed download too large/);
    expect(cancelled).toHaveBeenCalled();
  });

  it('refuses a declared content-length over the limit without reading the body', async () => {
    const pulled = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) { pulled(); controller.close(); },
    }, { highWaterMark: 0 });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200, headers: { 'content-length': '999' } })));
    await expect(downloadFeedBuffer(url, { maxBytes: 10 })).rejects.toThrow(/feed download too large/);
    expect(pulled).not.toHaveBeenCalled();
  });
});

// Every agency's nightly download calls it with the address alone; the options are for the weekly list (CIV-7360).
describe('downloadFeedBuffer with no options', () => {
  const refuse = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('unable to verify the first certificate'); }));

  it('waits three minutes, then tries curl with the same wait and the full size limit', async () => {
    refuse();
    const wait = vi.spyOn(AbortSignal, 'timeout');
    vi.mocked(execFileSync).mockReturnValue(Buffer.from('PK\u0003\u0004from-curl'));
    expect((await downloadFeedBuffer(url)).toString()).toBe('PK\u0003\u0004from-curl');
    expect(wait.mock.calls).toEqual([[180_000]]);
    expect(vi.mocked(execFileSync).mock.calls).toEqual([
      ['curl', ['-fsSL', '--max-filesize', String(FEED_DOWNLOAD_MAX_BYTES), url], { maxBuffer: FEED_DOWNLOAD_MAX_BYTES, timeout: 180_000 }],
    ]);
  });

  it('skips curl and changes the wait only when asked', async () => {
    refuse();
    const wait = vi.spyOn(AbortSignal, 'timeout');
    await expect(downloadFeedBuffer(url, { curl: false, timeoutMs: 5_000 })).rejects.toThrow('unable to verify');
    expect(wait.mock.calls).toEqual([[5_000]]);
    expect(execFileSync).not.toHaveBeenCalled();
  });
});

describe('an answer that is not a zip (CIV-7900)', () => {
  const page = (text = '<!DOCTYPE html>\n<html><title>Just a moment</title>') => new Response(text, { status: 200 });
  const waitsMs = [1, 1];

  it('is asked for again, and the timetable that follows is used', async () => {
    const answers = [page(), chunkedResponse(['PK\u0003\u0004', 'zip-bytes'])];
    const fetched = vi.fn(async () => answers.shift()!);
    vi.stubGlobal('fetch', fetched);
    expect((await downloadFeedBuffer(url, { waitsMs })).toString()).toBe('PK\u0003\u0004zip-bytes');
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('is refused after three answers, with its size and first words', async () => {
    const fetched = vi.fn(async () => page());
    vi.stubGlobal('fetch', fetched);
    await expect(downloadFeedBuffer(url, { waitsMs })).rejects.toThrow('not a zip file (50 bytes, starting "<!DOCTYPE html> <html><title>Just a moment</title>")');
    expect(fetched).toHaveBeenCalledTimes(3);
  });

  it('an empty answer is refused too', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => page('')));
    await expect(downloadFeedBuffer(url, { waitsMs })).rejects.toThrow('not a zip file (0 bytes)');
  });

  it('is named as such for an address with no https:// that only curl opens', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to parse URL'); }));
    vi.mocked(execFileSync).mockReturnValue(Buffer.from('<html>'));
    await expect(downloadFeedBuffer('example.invalid/gtfs.zip', { waitsMs: [] })).rejects.toThrow('not a zip file (6 bytes, starting "<html>")');
  });

  it("never prints the address's key when the page repeats it", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => page('No access for made-up-key today')));
    await expect(downloadFeedBuffer(`${url}?api_key=made-up-key`, { waitsMs })).rejects.toThrow('starting "No access for  today"'.replace('  ', ' … '));
  });

  it.each([['before a #', 'key=made-up#x', 'made-up'], ['with a second ?', 'key=made?up&token=other', 'made?up and other'], ['written with % codes', 'key=made%2Fup', 'made%2Fup and made/up']])('hides a key %s', async (_, query, repeated) => {
    vi.stubGlobal('fetch', vi.fn(async () => page(`No access for ${repeated}`)));
    const said = await downloadFeedBuffer(`${url}?${query}`, { waitsMs: [] }).catch((error: Error) => error.message);
    expect(said).toMatch(/starting "No access for …( and …)?"/);
  });

  it('that never turns into a timetable leaves refresh with no source and the reason, not a crash', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => page()));
    const picked = await pickFeedSource([{ kind: 'configured', url }], { download: u => downloadFeedBuffer(u, { waitsMs }), expiryToday: '20270104', log: () => {} });
    expect(picked.buf).toBeNull();
    expect(picked.firstCandidateError?.message).toMatch(/^not a zip file/);
  });
});

describe('the log of a second try (CIV-8178)', () => {
  const ZIP = 'PK\u0003\u0004zip-bytes';
  const told = async (first: () => Promise<Response>, second: () => Buffer) => {
    vi.stubGlobal('fetch', vi.fn(first));
    vi.mocked(execFileSync).mockImplementation(second);
    const tries: SecondTry[] = [];
    await downloadFeedBuffer(url, { waitsMs: [], onSecondTry: tried => tries.push(tried) }).catch(() => null);
    return tries;
  };
  const refused = async () => new Response('no', { status: 403 });
  const fails = () => { throw new Error('curl: (22)'); };

  it('says why the first try failed and whether the second got a timetable', async () => {
    expect(await told(refused, () => Buffer.from(ZIP))).toEqual([{ why: 'HTTP 403', worked: true }]);
    expect(await told(refused, fails)).toEqual([{ why: 'HTTP 403', worked: false }]);
    expect(await told(refused, () => Buffer.from('<html>'))).toEqual([{ why: 'HTTP 403', worked: false }]);
  });

  it('says nothing when the first try works', async () => {
    expect(await told(async () => chunkedResponse([ZIP]), fails)).toEqual([]);
  });

  it('gives an error by its code or its kind, never its words, which can hold an address with a key', async () => {
    const certificate = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', message: 'https://a.example/?key=secret' } });
    expect(await told(async () => { throw certificate; }, () => Buffer.from(ZIP))).toEqual([{ why: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', worked: true }]);
    expect(await told(async () => { throw new TypeError('Failed to parse URL from https://a.example/?key=secret'); }, fails)).toEqual([{ why: 'TypeError', worked: false }]);
  });

  it('names only an agency on the public site', () => {
    expect(secondTryLine('ddot', true, { why: 'HTTP 403', worked: false })).toContain('[second try] ddot: first try failed (HTTP 403); second try failed');
    expect(secondTryLine('a-hidden-one', false, { why: 'HTTP 401', worked: true })).not.toContain('a-hidden-one');
  });
});
