import type { ReactNode } from 'react';
import { MAP_KEY_PILL, MAP_KEY_PILL_HEADING, MAP_PILL_HEIGHT } from '../../styles';
import { readableTextOn } from '../../../shared/colors';

/** One colour of the map's frequency key, its words inside it. */
export interface MapKeyPillStep { color: string; label: string }

/**
 * The map's frequency key (CIV-4910, Ryan: "i asked for not a pill in pill format here for the colour part specifically but
 * for them to be the size of the pill"): one pill as tall as the map's other pills. Its heading sits on the white part at the
 * left; the colours fill the rest from top to bottom and out to the right end. The pill clips them, so a colour has no height,
 * rim or rounding of its own and the edges between them are straight. The main map, Live, Studio, Night and Frequent Service all
 * draw this one; the exported image draws the same shape (utils/mapExport).
 *
 * Every step's words start at the same place in its colour ("either left or right justified"), dark or white by contrast
 * (readableTextOn). The number steps share one width; a last step that is a word takes its own.
 */
export function MapKeyPill({ heading, unit, steps, label }: { heading: ReactNode; unit: string; steps: readonly MapKeyPillStep[]; /** Names the key where no card around it does. */ label?: string }) {
  return (
    <div data-legend-pill data-legend-bar className={`${MAP_KEY_PILL} ${MAP_PILL_HEIGHT}`} {...(label ? { role: 'group', 'aria-label': label } : {})}>
      <p className={MAP_KEY_PILL_HEADING}><span className="font-bold">{heading}</span> <span>{unit}</span></p>
      <div data-legend-colours className="grid flex-none" style={{ gridTemplateColumns: steps.length > 1 ? `repeat(${steps.length - 1}, minmax(max-content, 1fr)) max-content` : 'max-content' }}>
        {steps.map((step, i) => (
          <span key={step.label} data-legend-step={i} className="flex items-center justify-start px-2 max-sm:px-1 max-[24.3125rem]:px-[2px] last:pr-3 max-[24.3125rem]:last:pr-2 text-xs font-bold whitespace-nowrap" style={{ background: step.color, color: readableTextOn(step.color) }}>
            <span data-legend-number={i}>{step.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
