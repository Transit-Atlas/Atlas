import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNowSec } from '../useNowSec';

afterEach(() => vi.useRealTimers());

describe('useNowSec, the one now ticker', () => {
  it('reads now at once, then every `ms`', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { result } = renderHook(() => useNowSec(5_000));
    expect(result.current).toBe(1_000_000);
    act(() => { vi.advanceTimersByTime(4_999); });
    expect(result.current).toBe(1_000_000);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(1_005_000);
  });

  it('re-reads now at once when its reset keys change, then ticks on', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { result, rerender } = renderHook(({ k }: { k: number }) => useNowSec(30_000, [k]), { initialProps: { k: 0 } });
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(result.current).toBe(0);
    rerender({ k: 1 });
    expect(result.current).toBe(10_000);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(result.current).toBe(40_000);
  });

  it('does not tick while disabled, and re-reads now when enabled', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { result, rerender } = renderHook(({ on }: { on: boolean }) => useNowSec(1_000, [on], on), { initialProps: { on: false } });
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(result.current).toBe(0);
    rerender({ on: true });
    expect(result.current).toBe(5_000);
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(result.current).toBe(6_000);
  });
});
