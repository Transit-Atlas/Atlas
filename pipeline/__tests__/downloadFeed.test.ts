import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFeedBuffer } from '../downloadFeed.js';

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

afterEach(() => vi.unstubAllGlobals());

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
