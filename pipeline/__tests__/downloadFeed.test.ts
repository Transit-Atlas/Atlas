import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFeedBuffer } from '../downloadFeed.js';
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

  it("never prints the address's key when the page repeats it", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => page('No access for made-up-key today')));
    await expect(downloadFeedBuffer(`${url}?api_key=made-up-key`, { waitsMs })).rejects.toThrow('starting "No access for  today"'.replace('  ', ' … '));
  });

  it('that never turns into a timetable leaves refresh with no source and the reason, not a crash', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => page()));
    const picked = await pickFeedSource([{ kind: 'configured', url }], { download: u => downloadFeedBuffer(u, { waitsMs }), expiryToday: '20270104', log: () => {} });
    expect(picked.buf).toBeNull();
    expect(picked.firstCandidateError?.message).toMatch(/^not a zip file/);
  });
});
