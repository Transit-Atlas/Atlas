import { createContext, useContext, type MutableRefObject, type ReactNode } from 'react';
import type { PageMapOverlay } from './PageMapOverlay';

/**
 * Where Studio's map is framed (CIV-1925, CIV-1921). The Studio frame owns it, not its pages: one key per agency and route,
 * and the key last framed, kept across Live and Fleet. Switching pages keeps the map's centre and zoom, as the main map
 * does across its modes; it frames again only for a new agency. Opening a route is the page overlay's own CIV-6108
 * check (only when the route is not already on screen; closing never moves it), which replaces CIV-5737's
 * never-for-a-route for Live. A page spreads `useStudioMapFrame(loading)`
 * into its overlay and never builds a frame key of its own (oneFrame guard).
 */
export interface StudioMapFrame {
  frameKey: string;
  framedMemory: MutableRefObject<string | null>;
}

/**
 * The frame key: the agency alone. One rule for every Studio page. CIV-5737 (Atlas-Internal#1802, Ryan: "when i click//unclick a
 * route in halifax it changes the view it zoomes way our when i unclick the route"): unpicking a route never moves
 * the map (the key held the route, so unpicking framed the whole network); only a new agency, or a first open, frames
 * by this key. CIV-6108 replaces CIV-5737's picking half for Live: opening a route moves the map only when it is
 * not already on screen (PageMapLayer's openRouteLines check, the shared rule); closing still never moves it.
 */
export function studioFrameKey(slug: string): string {
  return `${slug}:agency`;
}

const Ctx = createContext<StudioMapFrame | null>(null);

export function StudioMapFrameProvider({ value, children }: { value: StudioMapFrame; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The overlay's framing fields. `loading`: what's drawn is still coming in, so the map waits to frame it whole. */
export function useStudioMapFrame(loading = false): StudioMapFrame & Required<Pick<PageMapOverlay, 'holdFrame'>> {
  const f = useContext(Ctx);
  if (!f) throw new Error('useStudioMapFrame must be used inside Studio');
  return { frameKey: f.frameKey, framedMemory: f.framedMemory, holdFrame: loading };
}
