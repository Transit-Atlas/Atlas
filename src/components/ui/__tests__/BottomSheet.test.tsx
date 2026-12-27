import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOTTOM_SHEET_FIT_CONTENT, BOTTOM_SHEET_FRAME, BottomSheetHandle, bottomSheetBodyClass, bottomSheetFrameClass, cardSheetSubject, useBottomSheet } from '../BottomSheet';

function Sheet({ subject }: { subject: string }) {
  const { expanded, handle } = useBottomSheet(subject);
  return <div data-testid="body" className={bottomSheetBodyClass(expanded)}><BottomSheetHandle expanded={expanded} handle={handle} /></div>;
}

describe('BottomSheet (#1028 item 23)', () => {
  // jsdom 31.2 throws on setPointerCapture for a pointer it never saw go down, as browsers do; fireEvent's
  // pointers are synthetic, so the test stands in for a real pointer that is down.
  beforeEach(() => { vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('a tap on the handle toggles it; a drag up opens, a drag down closes', () => {
    render(<Sheet subject="6" />);
    const handle = screen.getByRole('button', { name: 'Show more' });
    fireEvent.pointerDown(handle, { clientY: 500 }); fireEvent.pointerUp(handle, { clientY: 503 });
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('body').className).toContain('h-[calc(100dvh-76px)]');
    fireEvent.pointerDown(handle, { clientY: 300 }); fireEvent.pointerUp(handle, { clientY: 420 });
    expect(screen.getByTestId('body').className).toContain('h-[42dvh]');
    fireEvent.pointerDown(handle, { clientY: 500 }); fireEvent.pointerUp(handle, { clientY: 380 });
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument();
  });

  it('Enter or Space opens and shuts it, and a tap’s own click does not undo the tap (CIV-7391)', () => {
    render(<Sheet subject="6" />);
    const handle = screen.getByRole('button', { name: 'Show more' });
    // A key press reaches a button as a click with detail 0.
    fireEvent.click(handle);
    expect(handle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(handle);
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.pointerDown(handle, { clientY: 500 }); fireEvent.pointerUp(handle, { clientY: 501 });
    fireEvent.click(handle, { detail: 1 });
    fireEvent.click(handle);
    expect(handle).toHaveAttribute('aria-expanded', 'true');
  });

  it('a card of a few lines can be only as tall as its content, never past the short height (CIV-1413 D)', () => {
    const short = bottomSheetBodyClass(false, BOTTOM_SHEET_FIT_CONTENT);
    expect(short).toContain('h-auto');
    expect(short).toContain('max-h-[42dvh]');
    expect(short).not.toContain(' h-[42dvh]');
    expect(bottomSheetBodyClass(true, BOTTOM_SHEET_FIT_CONTENT)).toContain('h-[calc(100dvh-76px)]');
  });

  it('goes back to short when the subject changes', () => {
    const { result, rerender } = renderHook(({ s }) => useBottomSheet(s), { initialProps: { s: 'a' } });
    act(() => { result.current.handle.onPointerDown({ clientY: 10, currentTarget: {}, pointerId: 1 } as never); });
    act(() => { result.current.handle.onPointerUp({ clientY: 10 } as never); });
    expect(result.current.expanded).toBe(true);
    rerender({ s: 'b' });
    expect(result.current.expanded).toBe(false);
  });

  // CIV-6212: an expanded stop card, then the same stop id at another agency: the new card opens short, as any new card does.
  it('a stop with the same id at another agency opens short', () => {
    const { result, rerender } = renderHook(({ s }) => useBottomSheet(s), { initialProps: { s: cardSheetSubject(null, 'a::123') } });
    act(() => { result.current.handle.onPointerDown({ clientY: 10, currentTarget: {}, pointerId: 1 } as never); });
    act(() => { result.current.handle.onPointerUp({ clientY: 10 } as never); });
    expect(result.current.expanded).toBe(true);
    rerender({ s: cardSheetSubject(null, 'b::123') });
    expect(result.current.expanded).toBe(false);
    expect(cardSheetSubject('a::504', 'a::123')).toBe('a::504');
  });

  it('the map\'s cards give the sheet the stop\'s agency and id, not the bare stop id', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/Interval/SidebarControls.tsx', 'utf8');
    expect(src).toContain('useBottomSheet(sheetSubject)');
    expect(src).toContain('const sheetSubject = cardSheetSubject(selectedRoute, currentStop ? selectedStop : null);');
  });

  it('a custom short height replaces the default', () => {
    expect(bottomSheetBodyClass(false, 'h-[30dvh]')).toContain('h-[30dvh]');
    expect(bottomSheetBodyClass(false, 'h-[30dvh]')).not.toContain('h-[42dvh]');
  });

  it('opens by fading in and sliding up 16px, and closes the same way back (map sheet and History, CIV-900 P1)', () => {
    expect(bottomSheetFrameClass(true)).toBe(`${BOTTOM_SHEET_FRAME} opacity-100 translate-y-0`);
    expect(bottomSheetFrameClass(false)).toBe(`${BOTTOM_SHEET_FRAME} opacity-0 translate-y-4 pointer-events-none`);
    expect(BOTTOM_SHEET_FRAME).toContain('transition-[opacity,transform]');
  });
});
