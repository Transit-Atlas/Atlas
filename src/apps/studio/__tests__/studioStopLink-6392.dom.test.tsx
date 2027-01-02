// CIV-6392: with a stop open from a vehicle's card, Live's address names the stop and Studio's didn't, so a shared link lost it.
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLinkedStop, useStudioStopLink } from '../useStudioStopLink';

const stop = () => new URLSearchParams(window.location.search).get('stop');
describe("Studio Live's open stop is in the address (CIV-6392)", () => {
  beforeEach(() => window.history.replaceState(null, '', '/studio/live/ttc/7'));
  it('written while its card is open, gone when it closes or the page does', () => {
    const { rerender, unmount } = renderHook(({ id }: { id: string | null }) => useStudioStopLink('ttc', id), { initialProps: { id: '123' as string | null } });
    expect(stop()).toBe('ttc::123');
    rerender({ id: null });
    expect(stop()).toBeNull();
    rerender({ id: '456' });
    unmount();
    expect(stop()).toBeNull();
  });
  it("a link's stop opens on its own agency's page only", () => {
    window.history.replaceState(null, '', '/studio/live/ttc/7?stop=ttc::123');
    expect(renderHook(() => useLinkedStop('ttc')).result.current).toBe('123');
    expect(renderHook(() => useLinkedStop('yrt')).result.current).toBeNull();
  });
});
