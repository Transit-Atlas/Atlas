/**
 * CIV-4933: the home page's prerendered text (HomeStatic, written into #root by the build), read once before the app
 * mounts, and the flag the map sets on <html> at its first paint so the text can step aside for it.
 * Read at module load: main.tsx imports this before createRoot replaces #root.
 */
export const PRERENDERED_HOME_HTML: string =
  typeof document !== 'undefined' && window.location.pathname === '/' ? (document.getElementById('root')?.innerHTML.trim() ?? '') : '';

/** Set on <html> (data-map-painted) once the main map has drawn its first frame. */
export const MAP_PAINTED_ATTR = 'data-map-painted';

export function markMapPainted(): void {
  if (typeof document !== 'undefined') document.documentElement.setAttribute(MAP_PAINTED_ATTR, '');
}
