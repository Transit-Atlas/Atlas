import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { FLOATING_CARD, Z_PANEL, TRANSITION_BASE } from '../../styles';

/**
 * The phone bottom sheet a route or stop card opens in (the map's route card and History's route
 * view, #1028 item 23): short at first so the map stays visible, dragged or tapped up to read it all.
 */
export const BOTTOM_SHEET_FRAME = `fixed inset-x-0 bottom-0 ${Z_PANEL} flex flex-col transition-[opacity,transform] ${TRANSITION_BASE}`;

/** The sheet frame with its open or closed state: it fades and slides up 16px as it opens, and back down as it closes. */
export function bottomSheetFrameClass(visible: boolean): string {
  return `${BOTTOM_SHEET_FRAME} ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`;
}

/** The short state's height: enough of the card to read while the map stays visible. */
export const BOTTOM_SHEET_SHORT = 'h-[42dvh]';

/** A short sheet only as tall as its card, up to the usual short height: for a card of a few lines (Live's vehicle card, CIV-1413 D). */
export const BOTTOM_SHEET_FIT_CONTENT = 'h-auto max-h-[42dvh]';

/** The sheet's scrolling body; `collapsedHeight` is the short state's height class. */
export function bottomSheetBodyClass(expanded: boolean, collapsedHeight = BOTTOM_SHEET_SHORT): string {
  return `relative ${FLOATING_CARD} rounded-b-none px-4 pt-0 pb-[max(0.5rem,env(safe-area-inset-bottom))] overflow-y-auto overflow-x-hidden overscroll-contain transition-[height] ${TRANSITION_BASE} ${expanded ? 'h-[calc(100dvh-76px)]' : collapsedHeight}`;
}

/**
 * CIV-6212: what a card's sheet is about, for useBottomSheet: the route's key, else the open stop's key, which names its agency
 * and its stop. A stop with the same id at another agency is another subject, so its card opens short too.
 */
export function cardSheetSubject(routeKey: string | null, stopKey: string | null): string | null {
  return routeKey ?? stopKey;
}

/** Expanded state and the handle's pointer handlers; the sheet closes back to short when `subject` changes. */
export function useBottomSheet(subject: unknown) {
  const [expanded, setExpanded] = useState(false);
  const dragStart = useRef<number | null>(null);
  const pointedAt = useRef(-Infinity);
  useEffect(() => {
    setExpanded(false);
  }, [subject]);
  const onPointerDown = (event: PointerEvent) => {
    dragStart.current = event.clientY;
    // Keep receiving the pointer after the finger leaves the handle mid-drag.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerUp = (event: PointerEvent) => {
    const start = dragStart.current;
    dragStart.current = null;
    if (start == null) return;
    pointedAt.current = performance.now();
    const moved = event.clientY - start;
    if (Math.abs(moved) < 8) setExpanded(value => !value);
    else setExpanded(moved < 0);
  };
  const onPointerCancel = () => { dragStart.current = null; };
  // CIV-7391: Enter and Space arrive as a click with no pointer (detail 0). A click that follows a press or drag was
  // handled on release; acting on it too would undo that.
  const onClick = (event: MouseEvent) => {
    if (event.detail === 0 && performance.now() - pointedAt.current > 500) setExpanded(value => !value);
  };
  return { expanded, handle: { onPointerDown, onPointerUp, onPointerCancel, onClick } };
}

/** The grab handle at the top of the sheet. */
export function BottomSheetHandle({ expanded, handle }: { expanded: boolean; handle: ReturnType<typeof useBottomSheet>['handle'] }) {
  return (
    <button
      type="button"
      aria-label={expanded ? 'Show less' : 'Show more'}
      aria-expanded={expanded}
      onPointerDown={handle.onPointerDown}
      onPointerUp={handle.onPointerUp}
      onPointerCancel={handle.onPointerCancel}
      onClick={handle.onClick}
      className="sticky top-0 z-10 -mx-4 mb-1 flex w-[calc(100%+2rem)] touch-none justify-center bg-[var(--bg-panel)] pt-2.5 pb-2"
    >
      <BottomSheetGrip />
    </button>
  );
}

/** The handle's bar on its own, for a sheet that only fits its content and has nothing to drag open (CIV-4467). */
export function BottomSheetGrip() {
  return <span aria-hidden="true" className="h-1 w-10 rounded-full bg-[var(--border-primary)]" />;
}
