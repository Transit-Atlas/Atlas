import type { ReactNode } from 'react';
import { HOVER_TRANSITION, MAP_BADGE, MAP_NOTICE_SLOT, Z_PANEL } from '../../styles';

/**
 * The map's note, in the regular map's notice slot: Studio's pages on the main map, and the map apps' footer.
 * `action`: one short button after the line (CIV-5801: N147's "Show all routes"); only the button takes the pointer.
 */
export function MapNote({ children, action }: { children: ReactNode; action?: { label: string; onClick: () => void } }) {
  return (
    <div data-map-overlay="notice" className={`${MAP_NOTICE_SLOT} ${Z_PANEL} pointer-events-none`}>
      <p className={`${MAP_BADGE} m-0 min-h-8 px-3 py-1.5 text-xs text-[var(--text-muted)]`}>
        {children}
        {action && (
          <>
            {' '}
            <button type="button" onClick={action.onClick} className={`pointer-events-auto cursor-pointer whitespace-nowrap font-semibold text-[var(--accent)] hover:underline ${HOVER_TRANSITION}`}>{action.label}</button>
          </>
        )}
      </p>
    </div>
  );
}
