import { FadedLineRow, MapKeyPill, fadedLineAbove, type MapKeyPillFaded } from '../ui/MapKeyPill';
import { MapLegendCard } from '../ui/MapLegendCard';
import { useHeadwayTiers } from '../../hooks/useHeadwayTiers';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_NOW, MAP_KEY_FREQUENCY_UNIT, MAP_KEY_PART_PERIOD, MAP_LEGEND_LABEL } from '../../../shared/noticeCopy';
import { NOT_MEASURED_LABEL } from '../../../shared/liveWording';
import { FEATURES } from '../../../shared/config';
import { LIVE_CONTEXT_OPACITY, NOT_MEASURED_LINE_COLOUR, partPeriodLine } from './map/routeStyle';
import { headwayTierNumber } from '../../../shared/headwayText';
import { ContextKey } from './ContextLegend';
import type { ContextMetric } from '../../utils/contextLayer';

/**
 * The map's colour key. It reads the same palette as the map, so with colour-vision mode on it shows the friendly colours.
 * CIV-3980 (Ryan, 2026-12-04, picked 1: one colour bar): the heading "Frequency", then one bar with each step named under it.
 * The "Selected or in your filters" / "Other routes" rows ("Then remove those two things") and the on-demand coverage note
 * ("1", remove it; the About page keeps it) are gone.
 * CIV-4077 (Ryan, 2026-12-05): the heading reads "Frequency in minutes", "in minutes" not bold, and the steps are bare numbers
 * ("≤10"); Infrequent keeps its word. CIV-4686 (Ryan, 2026-12-08: "could it say Frequency in mins w the colours beside it instead
 * to make it a little shorter"): "Frequency (min)" sits left of the colours. CIV-4910: the key is one pill (MapKeyPill).
 */
export function PersistentMapLegend({ contextMetric = null, live = false, lightMode = true }: { /** The population / income shading that is on, if any: its scale joins this card. */ contextMetric?: ContextMetric | null; /** CIV-6107: Live is on, so the colours read the live gaps (Frequency now) and grey says not measured. */ live?: boolean; /** The faded line's colour follows the theme (partPeriodLine). */ lightMode?: boolean } = {}) {
  // CIV-6343: the dark map's key shows its lines' lighter Infrequent.
  const tiers = useHeadwayTiers({ darkMap: !lightMode });
  // The faded line's step (CIV-4269, Ryan 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"), in the map
  // layer's own colour and opacity. In Live a line drawn that way has no live reading (CIV-6107), so it says so instead.
  const fadedLabel = live ? NOT_MEASURED_LABEL : FEATURES.partPeriodLines ? MAP_KEY_PART_PERIOD : null;
  // Each in the colour and strength its lines are drawn at: Live's context lines, or the faded line for the theme.
  const line = live ? { colour: NOT_MEASURED_LINE_COLOUR, opacity: LIVE_CONTEXT_OPACITY } : partPeriodLine(lightMode);
  const faded: MapKeyPillFaded | null = fadedLabel ? { color: line.colour, opacity: line.opacity, label: fadedLabel, fitsFrom: live ? 375 : 360 } : null;
  return (
    // CIV-4909: the card takes its content's width (w-max), so it always wraps the bar and the numbers; MapLegendCard's
    // max-w still caps it at the screen.
    <MapLegendCard
      label={MAP_LEGEND_LABEL}
      className="w-max"
      pill
      above={(contextMetric || faded) && (
        <div className="space-y-1.5">
          {faded && <FadedLineRow faded={faded} />}
          {contextMetric && <ContextKey metric={contextMetric} />}
        </div>
      )}
      aboveClassName={contextMetric || !faded ? '' : fadedLineAbove(faded)}
    >
      <MapKeyPill
        heading={live ? MAP_KEY_FREQUENCY_NOW : MAP_KEY_FREQUENCY}
        unit={MAP_KEY_FREQUENCY_UNIT}
        steps={tiers.map(tier => ({ color: tier.color, label: Number.isFinite(tier.max) ? headwayTierNumber(tier.max) : tier.label }))}
        faded={faded}
      />
    </MapLegendCard>
  );
}
