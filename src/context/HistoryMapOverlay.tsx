import type { DayType } from '../../shared/dayTypes';
import React, { createContext, useContext, useState, useMemo, useCallback } from 'react';
import type { HistoryYearRoute } from '../../shared/historyYearMap';

export interface HistoryMapOverlay {
  slug: string;
  /** CIV-1963: a parent agency's feeds, whose lines on today's map are the open agency's (default: [slug]). */
  slugs?: string[];
  routeShortName: string;
  agencyCenter?: [number, number];
  routeGeometry?: number[][];  // historical shape for the selected period (AI-162, AI-161)
  selectedYear?: number;
  /** The selected year's routes (#1028 batch A): drawn on their own shape when they have one, else on today's map line. */
  yearRoutes?: HistoryYearRoute[];
  /** History's day: routes on today's map lines draw that day's line only, as the map does. */
  day?: DayType;
  /** CIV-6405: the year is before the agency's latest, so no other agency's lines (today's) draw on the map: only this year's. */
  pastYear?: boolean;
  /** CIV-4911: the agency or route History opened on, not one the user picked there: the map stays where it is. */
  opening?: boolean;
}

/** The feeds whose lines are the open History agency's: a parent's members, or the agency itself. */
export function historyOverlaySlugs(o: Pick<HistoryMapOverlay, 'slug' | 'slugs'>): string[] {
  return o.slugs ?? [o.slug];
}

/** CIV-4921 (dev-only History Compare): each side's year, set by History and shown on each half of the split map. */
export interface HistoryCompareSides {
  availableYears: number[];
  yearA: number;
  yearB: number;
  setYearA: (year: number) => void;
  setYearB: (year: number) => void;
  /** A side whose year was read the older way while the other's wasn't (CIV-4851): that side is labelled. */
  olderReadA: boolean;
  olderReadB: boolean;
}

interface ContextValue {
  overlay: HistoryMapOverlay | null;
  setOverlay: (overlay: HistoryMapOverlay | null) => void;
  /** CIV-4921: map B's overlay in History Compare (null otherwise). */
  overlayB: HistoryMapOverlay | null;
  setOverlayB: (overlay: HistoryMapOverlay | null) => void;
  historyCompare: HistoryCompareSides | null;
  setHistoryCompare: (sides: HistoryCompareSides | null) => void;
}

const HistoryMapOverlayContext = createContext<ContextValue | null>(null);

export function HistoryMapOverlayProvider({ children }: { children: React.ReactNode }) {
  const [overlay, setOverlayState] = useState<HistoryMapOverlay | null>(null);
  const setOverlay = useCallback((o: HistoryMapOverlay | null) => setOverlayState(o), []);
  const [overlayB, setOverlayBState] = useState<HistoryMapOverlay | null>(null);
  const setOverlayB = useCallback((o: HistoryMapOverlay | null) => setOverlayBState(o), []);
  const [historyCompare, setHistoryCompareState] = useState<HistoryCompareSides | null>(null);
  const setHistoryCompare = useCallback((c: HistoryCompareSides | null) => setHistoryCompareState(c), []);
  const value = useMemo(() => ({ overlay, setOverlay, overlayB, setOverlayB, historyCompare, setHistoryCompare }), [overlay, setOverlay, overlayB, setOverlayB, historyCompare, setHistoryCompare]);
  return (
    <HistoryMapOverlayContext.Provider value={value}>
      {children}
    </HistoryMapOverlayContext.Provider>
  );
}

export function useHistoryMapOverlay() {
  const ctx = useContext(HistoryMapOverlayContext);
  if (!ctx) throw new Error('useHistoryMapOverlay must be used within HistoryMapOverlayProvider');
  return ctx;
}

/** The overlay one map draws: map B (secondary) draws History Compare's side B, every other map History's own. */
export function useSideHistoryOverlay(secondary: boolean): HistoryMapOverlay | null {
  const { overlay, overlayB } = useHistoryMapOverlay();
  return secondary ? overlayB : overlay;
}

/** CIV-6062: an agency is open in History, so the map draws that year's routes (false outside the provider too). */
export function useHistoryAgencyOpen(): boolean {
  return !!useContext(HistoryMapOverlayContext)?.overlay;
}

/** The agency open in History, whose clock History's Now reads (null with none open, or outside the provider). */
export function useHistoryOverlaySlug(): string | null {
  return useContext(HistoryMapOverlayContext)?.overlay?.slug ?? null;
}

/** CIV-4921: History Compare's sides, or null (also outside the provider, so a map rendered alone never needs it). */
export function useHistoryCompareSides(): HistoryCompareSides | null {
  return useContext(HistoryMapOverlayContext)?.historyCompare ?? null;
}
