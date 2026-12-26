import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { downloadFeedBuffer } from '../downloadFeed.js';
import { FEED_DOWNLOAD_MAX_BYTES } from '../feedSizeLimits.js';

vi.mock('node:child_process', async original => ({ ...await original<typeof import('node:child_process')>(), execFileSync: vi.fn() }));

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
    vi.mocked(execFileSync).mockReturnValue(Buffer.from('PKfrom-curl'));
    expect((await downloadFeedBuffer(url)).toString()).toBe('PKfrom-curl');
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
