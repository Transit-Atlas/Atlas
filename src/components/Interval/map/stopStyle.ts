import { ACCENT_COLOUR, BORDER_PRIMARY, mapHalo } from '../../../../shared/rules/colours';
/** A stop feature's agencySlug::stopId key, the form selectedStop takes: a stop ID alone can repeat across agencies. */
export const STOP_KEY_EXPR = ['concat', ['coalesce', ['get', 'agencySlug'], ''], '::', ['coalesce', ['get', 'stopId'], '']] as const;

/**
 * How the map draws a stop: the regular map's stop dot (its `stops-layer`). Shared so every map that shows stops draws
 * them the same (CIV-1405); change it here and every map follows.
 */
export function stopDotPaint(lightMode: boolean, selectedStop?: string | null) {
  const accent = lightMode ? ACCENT_COLOUR.light : ACCENT_COLOUR.dark;
  const textDim = lightMode ? '#9ca3af' : 'rgba(255, 255, 255, 0.3)';
  const borderPrimary = lightMode ? BORDER_PRIMARY.light : BORDER_PRIMARY.dark;
  // The picked stop's tile feature carries agencySlug and stopId, so its dot is picked out by the same
  // composite key the click handler sets as selectedStop; the same stopId under another agency is a
  // different feature and stays dim. No selectedStop (a page map's own dots) draws every dot plain.
  const selected = selectedStop
    ? ['==', STOP_KEY_EXPR, selectedStop]
    : null;
  return {
    'circle-radius': [
      'interpolate', ['linear'], ['zoom'],
      12, 1.5,
      16, 4.5
    ],
    'circle-color': selected ? ['case', selected, accent, textDim] : textDim,
    'circle-stroke-color': selected ? ['case', selected, '#ffffff', borderPrimary] : borderPrimary,
    'circle-stroke-width': 1,
    'circle-opacity': 0.75,
    'circle-stroke-opacity': 0.6
  } as const;
}

/**
 * The "Stops most often late" map's stop dot (CIV-1405): the regular map's stop dot, a little bigger so a handful of stops
 * can be found on a zoomed-out map, yet small enough that stops close together along a street stay apart, growing with
 * the zoom like the regular map's. Each dot takes its own colour (`color`: how often the stop is late, in the Live key's
 * colours) with an outline in the basemap's colour, so it stands out from the route lines under it.
 */
export function lateStopDotPaint(lightMode: boolean) {
  return {
    ...stopDotPaint(lightMode),
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 12, 3, 16, 6],
    'circle-color': ['get', 'color'],
    'circle-stroke-color': mapHalo(lightMode),
    'circle-opacity': 1,
    'circle-stroke-opacity': 1,
  } as const;
}
