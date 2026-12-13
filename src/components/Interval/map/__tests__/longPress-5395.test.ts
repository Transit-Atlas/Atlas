// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_MS, LONG_PRESS_SLOP_PX, onLongPress } from '../useMapContextMenu';

// CIV-5395: iPhone Safari sends no contextmenu on a long press, so the map's menu (Report a problem) needs its own.
const touch = (el: HTMLElement, type: string, points: [number, number][]) => {
  const e = new Event(type, { bubbles: true }) as Event & { touches: { clientX: number; clientY: number }[] };
  Object.defineProperty(e, 'touches', { value: points.map(([clientX, clientY]) => ({ clientX, clientY })) });
  el.dispatchEvent(e);
};

describe('map long press (CIV-5395)', () => {
  let el: HTMLElement; let pressed: ReturnType<typeof vi.fn<(x: number, y: number) => void>>; let stop: () => void;
  beforeEach(() => { vi.useFakeTimers(); el = document.createElement('div'); pressed = vi.fn<(x: number, y: number) => void>(); stop = onLongPress(el, pressed); });
  afterEach(() => { stop(); vi.useRealTimers(); });

  it('opens at the finger after one finger is held still', () => {
    touch(el, 'touchstart', [[40, 60]]);
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(pressed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(pressed).toHaveBeenCalledWith(40, 60);
  });

  it('does nothing for a tap, a pan, or two fingers', () => {
    touch(el, 'touchstart', [[40, 60]]); touch(el, 'touchend', []);
    touch(el, 'touchstart', [[40, 60]]); touch(el, 'touchmove', [[40 + LONG_PRESS_SLOP_PX + 1, 60]]);
    touch(el, 'touchstart', [[40, 60], [90, 90]]);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('keeps a small wobble as a press, and stops listening after cleanup', () => {
    touch(el, 'touchstart', [[40, 60]]); touch(el, 'touchmove', [[43, 62]]);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toHaveBeenCalledTimes(1);
    stop();
    touch(el, 'touchstart', [[40, 60]]);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});
