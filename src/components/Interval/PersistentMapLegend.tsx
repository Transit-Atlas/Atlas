import { MapLegendCard } from '../ui/MapLegendCard';
import { useHeadwayTiers } from '../../hooks/useHeadwayTiers';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_UNIT, MAP_KEY_PART_PERIOD, MAP_LEGEND_LABEL } from '../../../shared/noticeCopy';
import { FEATURES } from '../../../shared/config';
import { PART_PERIOD_LINE_COLOUR, PART_PERIOD_LINE_OPACITY } from './map/routeStyle';
import { headwayTierNumber } from '../../../shared/headwayText';
import { ContextKey } from './ContextLegend';
import { MAP_PILL_HEIGHT } from '../../styles';
import { readableTextOn } from '../../../shared/colors';
import type { ContextMetric } from '../../utils/contextLayer';

/**
 * The map's colour key. It reads the same palette as the map, so with colour-vision mode on it shows the friendly colours.
 * CIV-3980 (Ryan, 2026-12-04, picked 1: one colour bar): the heading "Frequency", then one bar with each step named under it.
 * The "Selected or in your filters" / "Other routes" rows ("Then remove those two things") and the on-demand coverage note
 * ("1", remove it; the About page keeps it) are gone.
 * CIV-4077 (Ryan, 2026-12-05): the heading reads "Frequency in minutes", "in minutes" not bold, and the steps are bare numbers
 * ("≤10"); Infrequent keeps its word. CIV-4686 (Ryan, 2026-12-08: "could it say Frequency in mins w the colours beside it instead
 * to make it a little shorter"): "Frequency (min)" sits left of the bar on its row, the numbers under the bar.
 */
/** CIV-4910: every number's place inside its colour, one way for all ("either left or right justified"). */
const LEGEND_NUMBER_ALIGN = 'justify-start';

export function PersistentMapLegend({ contextMetric = null }: { /** The population / income shading that is on, if any: its scale joins this card. */ contextMetric?: ContextMetric | null } = {}) {
  const tiers = useHeadwayTiers();
  return (
    // CIV-4909: the card takes its content's width (w-max), so it always wraps the bar and the numbers; MapLegendCard's
    // max-w still caps it at the screen.
    <MapLegendCard label={MAP_LEGEND_LABEL} className="w-max">
      <div className="space-y-1">
        {/* CIV-4910 (Ryan picked 2: "What if the text was actually inside the colour thing instead", "numbers not centered in
            their own sections either left or right justified", "ideally it would be the same height as one of the pills"):
            each step's number sits inside its own colour, all aligned the same way (LEGEND_NUMBER_ALIGN), in a bar as tall as
            the bottom map pills (MAP_PILL_HEIGHT; Ryan: "i said to make this the same height as the othe rpills here", the About Atlas / What's New / Feedback / OpenStreetMap row), never squeezed (flex-none: on a phone the label wraps above it instead). The text is dark or white by contrast on each colour (readableTextOn).
            CIV-4908: colour and number are one element, so a number can never sit under another colour. The number steps share one width (the widest number's); the last step
            (Infrequent) takes its word's width, so the bar is never stretched to six Infrequent-wide steps. */}
        <div data-legend-bar className="flex flex-wrap items-center gap-y-1">
          <p className="pr-2 text-xs whitespace-nowrap text-[var(--text-muted)]"><span className="font-bold">{MAP_KEY_FREQUENCY}</span> {MAP_KEY_FREQUENCY_UNIT}</p>
          <div className={`grid flex-none overflow-hidden rounded-full ${MAP_PILL_HEIGHT}`} style={{ gridTemplateColumns: `repeat(${tiers.length - 1}, minmax(max-content, 1fr)) max-content` }}>
            {tiers.map((tier, i) => (
              <span key={tier.label} data-legend-step={i} className={`flex h-full items-center ${LEGEND_NUMBER_ALIGN} px-2 text-xs font-bold whitespace-nowrap`} style={{ background: tier.color, color: readableTextOn(tier.color) }}>
                <span data-legend-number={i}>{Number.isFinite(tier.max) ? headwayTierNumber(tier.max) : tier.label}</span>
              </span>
            ))}
          </div>
        </div>
        {/* CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): the faded line's own entry,
            drawn in the map layer's colour and opacity. The dev server only (FEATURES.partPeriodLines). */}
        {FEATURES.partPeriodLines && (
          <div data-legend-part-period className="flex items-center gap-2">
            <span aria-hidden className="h-1 w-6 flex-none rounded-full" style={{ background: PART_PERIOD_LINE_COLOUR, opacity: PART_PERIOD_LINE_OPACITY }} />
            <p className="text-xs whitespace-nowrap text-[var(--text-muted)]">{MAP_KEY_PART_PERIOD}</p>
          </div>
        )}
        {contextMetric && <div className="border-t border-[var(--border-primary)] mt-1.5 pt-1.5"><ContextKey metric={contextMetric} /></div>}
      </div>
    </MapLegendCard>
  );
}
