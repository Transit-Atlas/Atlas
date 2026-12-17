import { useEffect, useRef, type ReactNode } from 'react';
import { FLOATING_CARD, MAP_LEGEND_SLOT, Z_MAP_OVERLAY } from '../../styles';
import { MAP_OVERLAY_VARS, publishMapOverlayVar } from '../../mapOverlayLayout';

/**
 * The map key's card in its slot: bottom left, above the footer row (MAP_LEGEND_SLOT). The regular map's key and every
 * map app's key (Studio, the Live tool, CIV-1821) sit in it, so a key is never placed anywhere else. It publishes its
 * height plus a gap (--map-key-h) so the notice pill and the map apps' sidebar stop above it (CIV-1136).
 * `pill` (CIV-4910): the key itself is a pill (MapKeyPill), drawn with no card round it; `above` holds any extra key lines in
 * a small card over it.
 */
export function MapLegendCard({ label, className = 'w-72', pill = false, above = null, aboveClassName = '', children }: { label: string; /** Width; the regular map's is w-80 (CIV-4686: its label sits beside the bar). */ className?: string; pill?: boolean; above?: ReactNode; /** Where the card over the pill shows. */ aboveClassName?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => publishMapOverlayVar(MAP_OVERLAY_VARS.keyHeight, `${Math.round(el.getBoundingClientRect().height) + 8}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => { observer.disconnect(); publishMapOverlayVar(MAP_OVERLAY_VARS.keyHeight, null); };
  }, []);
  if (pill) {
    return (
      <aside ref={ref} aria-label={label} data-map-overlay="legend" className={`${MAP_LEGEND_SLOT} ${Z_MAP_OVERLAY} flex max-w-[calc(100vw-2.5rem)] flex-col items-start gap-2 pointer-events-auto`}>
        {above && <div className={`${FLOATING_CARD} ${className} ${aboveClassName} max-w-full p-3`}>{above}</div>}
        {children}
      </aside>
    );
  }
  return (
    <aside
      ref={ref}
      aria-label={label}
      data-map-overlay="legend"
      className={`${FLOATING_CARD} ${MAP_LEGEND_SLOT} ${Z_MAP_OVERLAY} ${className} max-w-[calc(100vw-2.5rem)] p-3 pointer-events-auto`}
    >
      {children}
    </aside>
  );
}
