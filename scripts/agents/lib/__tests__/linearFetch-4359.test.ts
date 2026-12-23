import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinearClient } from '../../../../shared/linearClient';

// CIV-4359: Cloudflare Workers throw "Illegal invocation" when the global fetch is called with another `this`
// (as this.fetchImpl(...) did), so the hosted MCP's requests for more use never reached Linear.
describe('LinearClient default fetch', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('calls the global fetch without binding it to the client', async () => {
    const workerLikeFetch = vi.fn(function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(new Response(JSON.stringify({ data: { viewer: { id: 'u1' } } }), { status: 200 }));
    });
    vi.stubGlobal('fetch', workerLikeFetch);
    const client = new LinearClient('test-key');
    await expect(client.query<{ viewer: { id: string } }>('{ viewer { id } }')).resolves.toEqual({ viewer: { id: 'u1' } });
    expect(workerLikeFetch).toHaveBeenCalledOnce();
  });
});
