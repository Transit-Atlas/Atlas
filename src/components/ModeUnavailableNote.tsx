import { useEffect, useMemo, useRef } from 'react';
import { FLOATING_CARD, Z_MODAL_TOP, CARD_NOTE, SIDEBAR_CARD_TOP, SIDEBAR_LEFT_EDGE, SIDEBAR_PANEL_WIDTH, sidebarFrameStyle } from '../styles';
import { agencyNames } from '../../shared/agencyName';
import { loadingText, modeNotCoveredText } from '../../shared/noticeCopy';

type NamedAgency = { slug: string; name: string; cities?: string[]; displayArea?: string };

/**
 * CIV-1861: what a dimmed Live or History tab says when tapped. It names the cities that have the view
 * (the lists come from their shared sources, passed in as slugs) and each one jumps there.
 */
export default function ModeUnavailableNote({ mode, slugs, agencies, onJump, onClose, sidebarLeft, searchBarWidth }: {
  mode: 'Live' | 'History';
  slugs: readonly string[];
  agencies: readonly NamedAgency[];
  onJump: (slug: string) => void;
  onClose: () => void;
  /** #1792: opens in the map cards' slot, at the search bar's left edge (useSidebarAnchor), not at the window's edge. */
  sidebarLeft?: number;
  /** #1917: and the search bar's width on desktop, as every left card. */
  searchBarWidth?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const wanted = new Set(slugs);
    return agencies
      .filter(a => wanted.has(a.slug))
      .map(a => ({ slug: a.slug, ...agencyNames(a).list }))
      .sort((a, b) => a.primary.localeCompare(b.primary));
  }, [slugs, agencies]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // The tabs toggle the note themselves.
      if (!ref.current?.contains(target) && !target?.closest('[data-mode-tab]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Where ${mode} is available`}
      className={`fixed ${SIDEBAR_CARD_TOP} left-6 ${SIDEBAR_LEFT_EDGE} ${SIDEBAR_PANEL_WIDTH} ${FLOATING_CARD} p-3 flex flex-col gap-2 ${Z_MODAL_TOP} pointer-events-auto`}
      style={sidebarFrameStyle(sidebarLeft, searchBarWidth)}
    >
      <p className="text-xs font-bold text-[var(--text-primary)]">{modeNotCoveredText(mode)}</p>
      {rows.length === 0 ? (
        <p className={CARD_NOTE}>{loadingText('the list')}</p>
      ) : (
        <ul className="flex flex-col max-h-64 overflow-y-auto -mx-1">
          {rows.map(r => (
            <li key={r.slug}>
              <button
                type="button"
                onClick={() => onJump(r.slug)}
                className="w-full text-left px-1 py-1.5 rounded text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)]"
              >
                {r.primary}{r.secondary && <span className="font-normal text-[var(--text-dim)]"> · {r.secondary}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
