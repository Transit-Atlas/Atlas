// #1877: dragging the map while following a vehicle ends Follow only: the drag carries on, the vehicle's card
// stays open, and no click is read at the drag's end. Closing the card (an ordinary empty-map click) still ends
// Follow and halts the camera at once, as CIV-5301 intends.
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { LiveVehiclesMapOverlay } from '../../../../context/LiveVehiclesMapOverlay';
import { useFollowVehicle } from '../../../../apps/live/liveVehicles/useFollowVehicle';
import { useLiveFollow } from '../useLiveFollow';

type Listener = (e: { originalEvent?: unknown }) => void;

function fakeMap() {
  const listeners = new Map<string, Set<Listener>>();
  const add = (type: string, fn: Listener) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn);
  };
  const stop = vi.fn();
  const map = {
    on: vi.fn((type: string, fn: Listener) => { add(type, fn); return map; }),
    off: vi.fn((type: string, fn: Listener) => { listeners.get(type)?.delete(fn); return map; }),
    once: vi.fn((type: string, fn: Listener) => { add(type, fn); return map; }),
    stop,
    easeTo: vi.fn(),
    getContainer: () => document.createElement('div'),
  };
  const fire = (type: string, e: { originalEvent?: unknown }) => { for (const fn of [...(listeners.get(type) ?? [])]) fn(e); };
  return { map, fire, stop };
}

function harness(fake: ReturnType<typeof fakeMap>) {
  const motionRef = { current: { at: () => [0, 0] as [number, number], target: () => null } };
  return renderHook(() => {
    const [cardVehicle, setCardVehicle] = useState<{ id: string; agencySlug: string } | null>({ id: 'a', agencySlug: 'yrt' });
    const { followVehicle, endFollow, toggleFollow } = useFollowVehicle(cardVehicle);
    const overlay = { vehicles: [], followVehicle, onFollowEnd: endFollow, cardRef: { current: null } } as unknown as LiveVehiclesMapOverlay;
    useLiveFollow({ current: fake.map } as never, true, overlay, motionRef as never);
    return { cardVehicle, followVehicle, toggleFollow, closeCard: () => setCardVehicle(null) };
  });
}

describe('dragging the map while following (#1877)', () => {
  it('ends Follow, keeps the card open and leaves the drag alone', () => {
    const fake = fakeMap();
    const { result } = harness(fake);
    act(() => result.current.toggleFollow());
    expect(result.current.followVehicle).toEqual({ agencySlug: 'yrt', id: 'a' });
    // A move the map made itself (no original event) is not a drag: Follow stays on.
    act(() => fake.fire('dragstart', {}));
    expect(result.current.followVehicle).not.toBeNull();
    act(() => fake.fire('dragstart', { originalEvent: {} }));
    expect(result.current.followVehicle).toBeNull();
    expect(result.current.cardVehicle).toEqual({ id: 'a', agencySlug: 'yrt' });
    // map.stop() resets the running drag and forgets where the press started, so the release reads as a click
    // that closes the card; the drag itself has already stopped Follow's camera move.
    expect(fake.stop).not.toHaveBeenCalled();
  });

  it('closing the card still ends Follow and halts the camera at once', () => {
    const fake = fakeMap();
    const { result } = harness(fake);
    act(() => result.current.toggleFollow());
    expect(result.current.followVehicle).not.toBeNull();
    act(() => result.current.closeCard());
    expect(result.current.followVehicle).toBeNull();
    expect(fake.stop).toHaveBeenCalledTimes(1);
  });
});
