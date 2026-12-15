// @vitest-environment jsdom
// CIV-5998: Spokane Transit hasn't agreed to its Live figures being shown, so they stay on the Mac. A public, preview or beta
// build never asks for the file they come from, and lists no Spokane vehicles either; only the dev build does.
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const file = { agency: 'spokane', route: '1', segments: [] };
async function build(mode: string) {
  vi.resetModules();
  vi.stubEnv('VITE_ATLAS_MODE', mode);
  vi.stubEnv('VITE_LIVE_ENABLED', 'true');
  const asked = vi.fn(async (_url: string) => new Response(JSON.stringify(file)));
  vi.stubGlobal('fetch', asked);
  const { useSegmentDelayStatus } = await import('../useSegmentDelay');
  const { localOnlyLiveSlugs } = await import('../../../shared/liveAccess');
  return { asked, useSegmentDelayStatus, localSlugs: localOnlyLiveSlugs(true, mode as 'dev') };
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

describe("Spokane's Live figures stay on the Mac (CIV-5998)", () => {
  it.each(['public', 'preview', 'beta'])('a %s build loads and shows none, even with Live switched on', async mode => {
    const { asked, useSegmentDelayStatus, localSlugs } = await build(mode);
    const { result } = renderHook(() => useSegmentDelayStatus('spokane', '1', true));
    await new Promise(r => setTimeout(r, 20));
    expect(asked).not.toHaveBeenCalled();
    expect(result.current).toEqual({ data: null, settled: true });
    expect(localSlugs).not.toContain('spokane');
  });
  it('the dev build loads them, so the test above would see a request', async () => {
    const { asked, useSegmentDelayStatus, localSlugs } = await build('dev');
    const { result } = renderHook(() => useSegmentDelayStatus('spokane', '1', true));
    await waitFor(() => expect(result.current.data).toMatchObject(file));
    expect(asked).toHaveBeenCalled();
    expect(localSlugs).toContain('spokane');
  });
});
