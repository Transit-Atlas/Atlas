import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2 } from 'lucide-react';
import { EXPAND_DIALOG_TABBED_HEIGHT, EXPAND_DIALOG_WIDTH, HIT_AREA_24, HOVER_TRANSITION, CARD_NOTICE } from '../../styles';
import { PanelCloseButton } from './PanelHeader';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useEscapeKey } from '../../hooks/useEscapeKey';

/**
 * The small icon that opens a chart's wide view, at the top right of the chart (the route card's hour chart, History's
 * route chart). Put it inside a `relative` box.
 */
export function ExpandButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`absolute right-0 top-[-2px] z-20 p-[4px] ${HIT_AREA_24} text-[var(--text-dim)] hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
    >
      {/* Exact px, not w-3/h-3: the root font is 14px, so rem sizes shrink to 10.5px. 12px tall
          like the label's text, centred on its 16px line (2px offset + 4px padding + 6px). */}
      <Maximize2 className="block w-[12px] h-[12px]" strokeWidth={2.5} />
    </button>
  );
}

/**
 * A chart's wide view over the page: a title, an optional grey note, a close button, then the chart. Escape, the close
 * button or a click outside closes it, the page behind does not scroll while it is open, and keyboard focus moves in,
 * stays inside and returns to the opener (CIV-6113). Render it only while open.
 */
export default function ExpandDialog({ title, note, ariaLabel, closeLabel, onClose, width = EXPAND_DIALOG_WIDTH, fixedSize = false, children }: {
  title: ReactNode;
  note?: ReactNode;
  ariaLabel: string;
  closeLabel: string;
  onClose: () => void;
  /** Its widest size, from styles.ts (EXPAND_DIALOG_WIDTH or EXPAND_DIALOG_WIDE_WIDTH). */
  width?: string;
  /**
   * CIV-4926 / CIV-5975 (Ryan: "the panmel should always stay the same size between tabs"; again: "I said prev that the panel
   * shoudlnt change size between tabs"): for a dialog whose content switches in place (tabs). One set height
   * (EXPAND_DIALOG_TABBED_HEIGHT) and the width it opened with, whatever is shown next; what's longer scrolls inside it.
   */
  fixedSize?: boolean;
  children: ReactNode;
}) {
  // CIV-5975: CIV-4926's measured height locked to whichever tab opened first, and the caller could still pass another width
  // per tab, so the panel changed size. A fixed-size dialog now has one set height and keeps the width it opened with.
  const [openWidth] = useState(width);
  const shownWidth = fixedSize ? openWidth : width;
  // The shared Escape handler (CIV-6113): capture phase, stopped there, so the same press cannot also
  // unmount the card holding the opener behind this dialog (and strand the focus returned to it).
  useEscapeKey(onClose);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  // Rendered only while open, so focus is trapped for its whole life and returns to the opener on unmount (CIV-6113).
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true);

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      className="fixed inset-0 z-[1700] flex items-center justify-center bg-[var(--bg-app)]/60 p-4 backdrop-blur-sm"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      {/* Solid: the panel colour is see-through, so it is laid over the page colour and nothing behind shows (CIV-1094). */}
      <div data-testid="expand-dialog-panel" className={`w-full min-w-0 ${shownWidth}${fixedSize ? ` ${EXPAND_DIALOG_TABBED_HEIGHT}` : ''} max-h-[calc(100vh-2rem)] overflow-y-auto overflow-x-hidden rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-app)] [background-image:linear-gradient(var(--bg-panel),var(--bg-panel))] p-5`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-black text-[var(--text-primary)]">{title}</h2>
            {note && <p className={`mt-1 ${CARD_NOTICE}`}>{note}</p>}
          </div>
          <PanelCloseButton onClick={onClose} label={closeLabel} size="dialog" />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
