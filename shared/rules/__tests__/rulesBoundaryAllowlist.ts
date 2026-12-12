/**
 * Today's known copies of rule values outside shared/rules/, by file and kind, with how many each file has (rules
 * audit 4.2). Seeded on 2026-11-17 so the boundary test lands green. The list may only shrink: a file with more than
 * its count fails (a new copy); a file with fewer passes, and the merge lowers its count here or deletes its row
 * (CIV-5077, scripts/audit/shrink-rules-boundary.ts).
 */
import type { RuleKind } from './rulesBoundaryScan';

/** Why each kind is still allowed, and which audit step moves it into shared/rules/. */
export const KIND_REASONS: Record<RuleKind, string> = {
  'definition': "a rule constant or type defined outside shared/rules (moves with its kind)",
  'scale-array': "a frequency scale typed by hand (step 1, frequency scales)",
  'grace-formula': "the grace formula typed by hand (step 1)",
  'period-minutes': "a period window in minutes; move 4 put every window in shared/rules/periods.ts, so only numbers that merely match one remain",
  'route-type-digit': "a route_type compared to a bare digit; move 9 named them all (ROUTE_TYPE in shared/rules/modes.ts), so none is allowed",
  'origin': "a site or R2 origin typed by hand (step 6, paths)",
  'colour': "a colour typed by hand: a one-use local palette (export theme, context ramps, story maps, debug) or a copy of a CSS token MapLibre can't read (move 8 left these)",
  'min-sample': "a minimum sample of 30 typed by hand (step 2, Live thresholds)",
  'earth-radius': "the earth's radius typed by hand (step 7, limits)",
  'colour-copy': "a colour from shared/rules/colours.ts typed again in a stylesheet or a Tailwind [#hex] class (CIV-1814 sweep)",
};

export const KNOWN_COPIES: Record<string, Partial<Record<RuleKind, number>>> = {
  'index.html': { 'origin': 9 },
  // Not period values: city populations that happen to match a period minute.
  'pipeline/discover-gaps.ts': { 'period-minutes': 2 },
  'pipeline/feedReview.ts': { 'definition': 1 },
  'pipeline/route-report.ts': { 'definition': 1 },
  // CIV-4885: the share map's own credit pill (inline CSS in the page it renders), not a rules colour.
  'scripts/build/build-share-maps.ts': { 'colour': 2 },
  // CIV-4875: not rule values: an rgb() in a log line and the dark header's [15, 15, 15] as a fallback page colour in a browser check.
  'scripts/audit/check-logo-icon.mjs': { 'colour': 1, 'scale-array': 1 },
  // CIV-4885: the planner pictures' dark theme and pill surfaces, not in shared/rules (light bg and text now import it).
  'scripts/planner-pictures/capture.mts': { 'colour': 2 },
  'shared/config.ts': { 'definition': 2 },
  // CIV-1814: the night and frequent-service grades' one home each, replacing four typed copies; they move with step 1.
  'shared/frequentService.ts': { 'scale-array': 1 },
  'shared/liveWording.ts': { 'definition': 1 },
  'shared/nightService.ts': { 'scale-array': 1 },
  // Not a period value: a bus time (2:33 AM) in the story's placeholder.
  'src/apps/AirportStory.tsx': { 'period-minutes': 1 },
  // CIV-4885: the airport story's invisible hit and casing paints, its grey dots and white rings, and CSS-lookup fallbacks.
  'src/components/AirportStoryMap.tsx': { 'colour': 6 },
  // CIV-4885: the export's own route casing, light and dark (the export has its own paper palette, mapExport.ts).
  'src/components/Interval/map/useMapExport.ts': { 'colour': 1 },
  // CIV-4885: invisible hit-layer paints (#000 at opacity 0) and the debug highlight palette, not colours anyone reads.
  'src/components/Interval/map/mapLayers.ts': { 'colour': 6 },
  // CIV-4885: the stop dot's own dim grey and its selected white fill; no token or rules colour means them.
  'src/components/Interval/map/stopStyle.ts': { 'colour': 2 },
  // CIV-4885: the context fill's base paint, recoloured by the ramp in contextLayer.ts.
  'src/components/Interval/map/useContextLayer.ts': { 'colour': 1 },
  // CIV-4885: a fallback when the page's background can't be read.
  'src/components/ModeTransition.tsx': { 'colour': 1 },
  // CIV-4885: a mask gradient (only its alpha counts), not a colour on screen.
  'src/components/PageContents.tsx': { 'colour': 1 },
  // The stylesheet's theme tokens repeat rules colours that CSS can't import; seeded 2026-12-07 when .css joined the scan.
  // CIV-4868: +2 for --accent light and dark, now ACCENT_COLOUR in colours.ts (map paint's copies in stopStyle.ts went);
  // cssColourParity.test.ts keeps the stylesheet's values equal to the shared ones.
  'src/styles/index.css': { 'colour-copy': 43 },
  // CIV-4875: not rule values: the story's [age, agencies] counts, two of which happen to be all scale numbers.
  'shared/freeChildFares.ts': { 'scale-array': 2 },
  // CIV-4885: the context layer's density and income ramps and its no-data grey, one-use palettes.
  'src/utils/contextLayer.ts': { 'colour': 3 },
  // CIV-4885: the map export's own paper palette, light and dark.
  'src/utils/mapExport.ts': { 'colour': 2 },
  // CIV-4885: the export legend's grey for a route whose colour couldn't be read.
  'src/utils/mapExportDetails.ts': { 'colour': 1 },
  'vercel.json': { 'origin': 1 },
};
