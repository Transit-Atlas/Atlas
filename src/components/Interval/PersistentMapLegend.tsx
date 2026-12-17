import { MapKeyPill } from '../ui/MapKeyPill';
import { MapLegendCard } from '../ui/MapLegendCard';
import { useHeadwayTiers } from '../../hooks/useHeadwayTiers';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_NOW, MAP_KEY_FREQUENCY_UNIT, MAP_KEY_PART_PERIOD, MAP_LEGEND_LABEL } from '../../../shared/noticeCopy';
import { NOT_MEASURED_LABEL } from '../../../shared/liveWording';
import { FEATURES } from '../../../shared/config';
import { PART_PERIOD_LINE_COLOUR, PART_PERIOD_LINE_OPACITY } from './map/routeStyle';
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
export function PersistentMapLegend({ contextMetric = null, live = false }: { /** The population / income shading that is on, if any: its scale joins this card. */ contextMetric?: ContextMetric | null; /** CIV-6107: Live is on, so the colours read the live gaps (Frequency now) and grey says not measured. */ live?: boolean } = {}) {
  const tiers = useHeadwayTiers();
  return (
    // CIV-4909: the card takes its content's width (w-max), so it always wraps the bar and the numbers; MapLegendCard's
    // max-w still caps it at the screen.
    <MapLegendCard
      label={MAP_LEGEND_LABEL}
      className="w-max"
      pill
      above={(FEATURES.partPeriodLines || contextMetric || live) ? (
        <div className="space-y-1.5">
          {/* CIV-6107: in Live, grey is a line with no live reading (the paint's no-reading grey, as the faded line
              below draws its own): the key says so, in the shared not-measured words. */}
          {live && (
            <div data-legend-not-measured className="flex items-center gap-2">
              <span aria-hidden className="h-1 w-6 flex-none rounded-full" style={{ background: PART_PERIOD_LINE_COLOUR, opacity: PART_PERIOD_LINE_OPACITY }} />
              <p className="text-xs whitespace-nowrap text-[var(--text-muted)]">{NOT_MEASURED_LABEL}</p>
            </div>
          )}
          {/* CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): the faded line's own entry,
              drawn in the map layer's colour and opacity. The dev server only (FEATURES.partPeriodLines). */}
          {FEATURES.partPeriodLines && (
            <div data-legend-part-period className="flex items-center gap-2">
              <span aria-hidden className="h-1 w-6 flex-none rounded-full" style={{ background: PART_PERIOD_LINE_COLOUR, opacity: PART_PERIOD_LINE_OPACITY }} />
              <p className="text-xs whitespace-nowrap text-[var(--text-muted)]">{MAP_KEY_PART_PERIOD}</p>
            </div>
          )}
          {contextMetric && <div className={FEATURES.partPeriodLines || live ? 'border-t border-[var(--border-primary)] pt-1.5' : ''}><ContextKey metric={contextMetric} /></div>}
        </div>
      ) : null}
    >
      <MapKeyPill
        heading={live ? MAP_KEY_FREQUENCY_NOW : MAP_KEY_FREQUENCY}
        unit={MAP_KEY_FREQUENCY_UNIT}
        steps={tiers.map(tier => ({ color: tier.color, label: Number.isFinite(tier.max) ? headwayTierNumber(tier.max) : tier.label }))}
      />
    </MapLegendCard>
  );
}
