// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const moved = vi.hoisted(() => vi.fn());
vi.mock('../mapView', async importOriginal => ({ ...(await importOriginal<object>()), moveMapView: moved }));
const { useSelectionFraming } = await import('../useSelectionFraming');

const agencies = [{ slug: 'nashvillemta', center: [36.16, -86.78] }, { slug: 'marta', center: [33.75, -84.39] }] as never;
const link = { lat: 36.165, lon: -86.78, zoom: 11 };

/** Opens the map from a link, with the agency list there from the start or only later. */
function open(initialMapCenter: typeof link | undefined, listFirst: boolean) {
  moved.mockClear();
  const map = {} as never;
  const props = (slug: string | null, list = agencies) => ({ agencies: list, selectedAgencySlug: slug, selectedRoute: null, selectedStop: null, initialOnDemandSlug: null, initialMapCenter, regionalView: undefined as never });
  const { rerender } = renderHook((p: ReturnType<typeof props>) => useSelectionFraming({ current: map }, true, p), { initialProps: props('nashvillemta', listFirst ? agencies : ([] as never)) });
  rerender(props('nashvillemta'));
  return { pick: (slug: string | null) => rerender(props(slug)), centres: () => moved.mock.calls.map(call => (call[2] as { fly: { center: number[] } }).fly.center) };
}

describe('a link that opens an agency at a position (CIV-7554)', () => {
  it('stays at that position, whenever the agency list arrives', () => {
    expect(open(link, true).centres()).toEqual([]);
    expect(open(link, false).centres()).toEqual([]);
  });
  it('goes to the agency when the link has no position', () => {
    expect(open(undefined, false).centres()).toEqual([[-86.78, 36.16]]);
  });
  it('still goes to an agency picked afterwards, the link’s own one included', () => {
    const map = open(link, true);
    map.pick('marta');
    expect(map.centres()).toEqual([[-84.39, 33.75]]);
    map.pick(null);
    map.pick('nashvillemta');
    expect(map.centres()).toEqual([[-84.39, 33.75], [-86.78, 36.16]]);
  });
});
