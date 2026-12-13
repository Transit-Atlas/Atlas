import { useEffect, useMemo, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { Agency } from '../../../appView/agencyType';
import { getAgencyBbox } from '../../../hooks/useAgencyData';
import { bboxIntersects } from '../../../../shared/onDemandData';

/**
 * CIV-4919 (Ryan: "The fact the line was thin when it should not be is the bug"; "They should look how they are supposed
 * to look"): Studio with no page open keeps its remembered agency in focus and draws every other agency's lines faded,
 * thin and pale (#1744). Away from that agency, say Colorado Springs with TTC remembered, that faded every line in view.
 * The focus now holds only while one of the focus agencies' areas is in view; elsewhere the lines draw at their own
 * width and colour. Re-checked when the map stops moving.
 */
export function focusAgenciesInView(focus: readonly string[] | null, agencies: readonly Agency[], view: { s: number; w: number; n: number; e: number } | null): string[] | null {
  if (!focus?.length || !view) return focus?.length ? [...focus] : null;
  const bySlug = new Map(agencies.map(a => [a.slug, a]));
  const inView = focus.filter(slug => { const a = bySlug.get(slug); return !a || bboxIntersects(getAgencyBbox(a), view); });
  return inView.length ? inView : null;
}

export function useFocusAgencyInView(mapRef: React.RefObject<maplibregl.Map | null>, mapLoaded: boolean, focus: string[] | null, agencies: readonly Agency[]): string[] | null {
  const [view, setView] = useState<{ s: number; w: number; n: number; e: number } | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !focus?.length) return;
    const read = () => { const b = map.getBounds(); setView({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }); };
    read();
    map.on('moveend', read);
    return () => { map.off('moveend', read); };
  }, [mapRef, mapLoaded, focus]);
  const key = focusAgenciesInView(focus, agencies, view)?.join('|') ?? '';
  // One array per distinct result, so the map's styling re-runs only when the focus actually changes.
  return useMemo(() => (key ? key.split('|') : null), [key]);
}
