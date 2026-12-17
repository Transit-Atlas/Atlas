import React from 'react';
import { SIDEBAR_CARD_TOP, Z_PANEL_RAISED } from '../../styles';
import { MAP_BELOW_TOP_BAR_DESKTOP } from '../../mapOverlayLayout';

// The saved frequency filter. Every value was saved, so returning viewers held the old every-60 default; a new key
// lets the All default (CIV-2898) reach them once, and any filter they pick from then on is kept.
export const HEADWAY_PREF_KEY = 'atlas_pref_headway_all';

// Versioned because the original preference could accidentally persist only
// agencies in the current viewport when the bulk "All" action was used.
export const AGENCY_PREF_STORAGE_KEY = 'atlas_pref_agencies_off_v2';

export function readSavedAgenciesOff(): Set<string> {
  try {
    const saved = localStorage.getItem(AGENCY_PREF_STORAGE_KEY);
    return saved ? new Set(JSON.parse(saved) as string[]) : new Set();
  } catch {
    return new Set();
  }
}

export const EMPTY_LAYERS: Record<string, GeoJSON.FeatureCollection> = {};

/** The gap between Compare's two maps (`gap-1`), which the split's entry ease draws as the divider (CIV-1567). */
export const COMPARE_DIVIDER = '0.25rem';

/**
 * Where a compare side's label and controls sit on its map: top right of each half on desktop (never wider than its half),
 * centred on phones (where the halves stack). Both sit just under the top bar; map B's
 * starts lower where the bar's buttons wrap onto a second row above it (CIV-6286). On phones map B is the lower half with no search bar over it, so its label sits near that half's top. The wrapper ignores pointer events so the map stays
 * draggable around it; the controls inside turn them back on. One step above the panels so a chip's
 * menu opens over the phone route sheet instead of behind it.
 */
export function CompareSideSlot({ side, className = '', children }: { side: 'A' | 'B'; className?: string; children: React.ReactNode }) {
  return (
    <div data-map-overlay={`compare-label-${side}`} className={`absolute ${side === 'A' ? SIDEBAR_CARD_TOP : `top-3 ${MAP_BELOW_TOP_BAR_DESKTOP}`} left-1/2 -translate-x-1/2 sm:left-4 sm:translate-x-0 sm:right-4 sm:flex sm:justify-end ${Z_PANEL_RAISED} pointer-events-none ${className}`}>
      {children}
    </div>
  );
}

export const PENDING_ROUTE_TIMEOUT_MS = 20000;
