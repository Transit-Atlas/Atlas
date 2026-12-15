import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2 } from 'lucide-react';
import { EXPAND_DIALOG_WIDTH, HOVER_TRANSITION, CARD_NOTICE } from '../../styles';
import { PanelCloseButton } from './PanelHeader';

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
      className={`absolute right-0 top-[-2px] z-20 p-[4px] text-[var(--text-dim)] hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
    >
      {/* Exact px, not w-3/h-3: the root font is 14px, so rem sizes shrink to 10.5px. 12px tall
          like the label's text, centred on its 16px line (2px offset + 4px padding + 6px). */}
      <Maximize2 className="block w-[12px] h-[12px]" strokeWidth={2.5} />
    </button>
  );
}

/**
 * A chart's wide view over the page: a title, an optional grey note, a close button, then the chart. Escape, the close
 * button or a click outside closes it, and the page behind does not scroll while it is open. Render it only while open.
 */
export default function ExpandDialog({ title, note, ariaLabel, closeLabel, onClose, width = EXPAND_DIALOG_WIDTH, fixedHeight = false, children }: {
  title: ReactNode;
  note?: ReactNode;
  ariaLabel: string;
  closeLabel: string;
  onClose: () => void;
  /** Its widest size, from styles.ts (EXPAND_DIALOG_WIDTH or EXPAND_DIALOG_WIDE_WIDTH). */
  width?: string;
  /**
   * CIV-4926 (Ryan: "the panmel should always stay the same size between tabs"): the height its first view needs, kept whatever is shown next, for a dialog
   * whose content switches in place (tabs); what's longer scrolls inside it.
   */
  fixedHeight?: boolean;
  children: ReactNode;
}) {
  // CIV-4926: a fixed-height dialog takes the height its first view needs (no blank half on Permissions) and keeps it,
  // so switching tabs never changes its size; a longer view scrolls inside it.
  const panelRef = useRef<HTMLDivElement>(null);
  const [lockedHeight, setLockedHeight] = useState<number | null>(null);
  useLayoutEffect(() => { if (fixedHeight && panelRef.current) setLockedHeight(panelRef.current.offsetHeight); }, [fixedHeight]);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      className="fixed inset-0 z-[1700] flex items-center justify-center bg-[var(--bg-app)]/60 p-4 backdrop-blur-sm"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      {/* Solid: the panel colour is see-through, so it is laid over the page colour and nothing behind shows (CIV-1094). */}
      <div ref={panelRef} style={lockedHeight ? { height: lockedHeight } : undefined} className={`w-full min-w-0 ${width} max-h-[calc(100vh-2rem)] overflow-y-auto overflow-x-hidden rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-app)] [background-image:linear-gradient(var(--bg-panel),var(--bg-panel))] p-5`}>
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
