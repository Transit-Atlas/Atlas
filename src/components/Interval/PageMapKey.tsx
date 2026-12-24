import { usePageMapOverlay } from '../../context/PageMapOverlay';
import type { ContextMetric } from '../../utils/contextLayer';
import { mapKeyFor } from './mapKeyFor';
import { PersistentMapLegend } from './PersistentMapLegend';

/**
 * The map's one colour key, on every page with a map (CIV-6300): the main map, Live and Studio's pages. mapKeyFor says which key
 * the lines need. A component of its own, so a page's polls redraw only the key and not the whole map screen.
 */
export function PageMapKey({ shown, ownKey, live, pageView, contextMetric, lightMode }: {
  shown: boolean; ownKey: boolean; live: boolean; lightMode: boolean;
  /** A page is drawn on the map (Studio's). */
  pageView: boolean;
  /** The population / income shading that is on, if any. */
  contextMetric: ContextMetric | null;
}) {
  const { overlay } = usePageMapOverlay();
  const key = mapKeyFor({ shown, ownKey, live, page: pageView ? { lineColours: overlay?.lineColours ?? null } : null });
  return key && <PersistentMapLegend contextMetric={contextMetric} live={key === 'frequencyNow'} lightMode={lightMode} />;
}
