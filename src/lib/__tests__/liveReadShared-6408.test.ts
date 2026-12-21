import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveRead } from '../liveCloudFetch';

// CIV-6408: a route open asked the cloud reader for the same recent half hour and trips today twice at once.
const nextTask = () => new Promise(done => setTimeout(done, 0));

describe('identical Live reads asked in the same moment are asked once (CIV-6408)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stub = () => {
    let n = 0;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ answer: ++n }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('two reads of one address at once make one request, and each reader gets the whole answer', async () => {
    const fetchMock = stub();
    const [a, b] = await Promise.all([liveRead('https://x.test/live/recent?agency=ttc&route=504'), liveRead('https://x.test/live/recent?agency=ttc&route=504')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await a.json()).toEqual({ answer: 1 });
    expect(await b.json()).toEqual({ answer: 1 });
  });

  it('a read in a later moment asks again, so nothing goes stale or waits on a hung read', async () => {
    const fetchMock = stub();
    await (await liveRead('https://x.test/live/recent?agency=ttc&route=7')).json();
    await nextTask();
    expect(await (await liveRead('https://x.test/live/recent?agency=ttc&route=7')).json()).toEqual({ answer: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a read that never answers does not hold up a later one', async () => {
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(new Response('{"answer":2}'));
    vi.stubGlobal('fetch', fetchMock);
    void liveRead('https://x.test/live/recent?agency=ttc&route=1');
    await nextTask();
    expect(await (await liveRead('https://x.test/live/recent?agency=ttc&route=1')).json()).toEqual({ answer: 2 });
  });

  it('different addresses are asked apart', async () => {
    const fetchMock = stub();
    await Promise.all([liveRead('https://x.test/live/recent?agency=ttc&route=504'), liveRead('https://x.test/live/trips-today?agency=ttc&route=504')]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a failed read fails for every reader that shared it, and the next read asks again', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const both = await Promise.allSettled([liveRead('https://x.test/live/agency?agency=ttc'), liveRead('https://x.test/live/agency?agency=ttc')]);
    expect(both.map(r => r.status)).toEqual(['rejected', 'rejected']);
    await nextTask();
    await liveRead('https://x.test/live/agency?agency=ttc');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
