import { MAP_KEY_PILL, MAP_KEY_PILL_HEADING, MAP_PILL_HEIGHT } from '../../styles';
import { readableTextOn, readableTextOnFaded } from '../../../shared/colors';

/** One colour of the map's frequency key, its words inside it. */
export interface MapKeyPillStep { color: string; label: string }
export interface MapKeyPillFaded extends MapKeyPillStep { opacity: number; /** The narrowest phone, in px, whose pill has room for the words. */ fitsFrom: 360 | 375 }

/** Phones (389px = 24.3125rem, 413px = 25.8125rem): the steps give up side padding as the room runs out. The last one keeps more, to clear the curve. */
const STEP = 'flex items-center justify-start px-2 max-sm:px-1 max-[24.3125rem]:px-[2px] max-[21.5rem]:px-px last:pr-3 max-[24.3125rem]:last:pr-2 max-[21.5rem]:last:pr-[7px] text-xs whitespace-nowrap';
const STEP_BESIDE_FADED = 'max-[25.8125rem]:px-[2px] max-[24.3125rem]:px-px';
/** The narrowest phone whose pill has room for the faded step, by how wide its words are. Below it the last colour ends the pill
 *  and the line shows in a small card above, so it is never cut off or left out. */
const FADED_FROM = {
  360: { step: 'max-[22.4375rem]:hidden', lastColour: 'max-[22.4375rem]:!pr-[7px]', above: 'min-[22.5rem]:hidden' },
  375: { step: 'max-[23.375rem]:hidden', lastColour: 'max-[23.375rem]:!pr-[7px]', above: 'min-[23.4375rem]:hidden' },
} as const;
/** Where the card over the pill shows, when the faded line is all it holds. */
export const fadedLineAbove = (faded: MapKeyPillFaded): string => FADED_FROM[faded.fitsFrom].above;

/**
 * CIV-4269 (Ryan, of the key: "Honestly the label looks ugly as fuck", "Like mabe if we unbold the times in the albel idk"): the
 * minute steps ("≤10" to "≤60") are regular weight; a step that is a word ("Infrequent") keeps its bold, as before.
 */
export const stepWeight = (label: string): string => (/\d/.test(label) ? 'font-normal' : 'font-bold');

/** The line's colour at its own opacity over the panel, as faded as the map draws it. */
function fadedFill({ color, opacity }: MapKeyPillFaded): string {
  const tint = `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
  return `linear-gradient(${tint}, ${tint}), var(--bg-panel)`;
}

/** Words on one line, or on two of about the same length on a phone, where the pill has no room for them side by side. */
function TwoLinesOnPhones({ text }: { text: string }) {
  const words = text.split(' ');
  const longest = (at: number) => Math.max(words.slice(0, at).join(' ').length, words.slice(at).join(' ').length);
  const at = words.slice(1).reduce((best, _, i) => (longest(i + 1) < longest(best) ? i + 1 : best), 1);
  return <><span className="max-sm:block">{words.slice(0, at).join(' ')}</span>{words.length > 1 && <>{' '}<span className="max-sm:block">{words.slice(at).join(' ')}</span></>}</>;
}

/** The faded line as a row of its own: a piece of line beside its words. */
export function FadedLineRow({ faded }: { faded: MapKeyPillFaded }) {
  return (
    <div data-legend-faded-line className={`flex items-center gap-2 ${fadedLineAbove(faded)}`}>
      <span aria-hidden className="h-1 w-6 flex-none rounded-full" style={{ background: faded.color, opacity: faded.opacity }} />
      <p className="text-xs whitespace-nowrap text-[var(--text-muted)]">{faded.label}</p>
    </div>
  );
}

/**
 * The map's frequency key (CIV-4910, Ryan: "i asked for not a pill in pill format here for the colour part specifically but
 * for them to be the size of the pill"): one pill as tall as the map's other pills. Its heading sits on the white part at the
 * left; the colours fill the rest from top to bottom and out to the right end. The pill clips them, so a colour has no height,
 * rim or rounding of its own and the edges between them are straight. The main map, Live, Studio, Night and Frequent Service all
 * draw this one; the exported image draws the same shape (utils/mapExport).
 *
 * Every step's words start at the same place in its colour ("either left or right justified"), dark or white by contrast
 * (readableTextOn). The number steps share one width; a last step that is a word takes its own. A line the map draws faded is
 * the step after them (Ryan, 2026-12-16: "and why would it not be integrated with the colour pill then").
 */
export function MapKeyPill({ heading, unit, steps, faded, label }: { heading: string; unit: string; steps: readonly MapKeyPillStep[]; /** The last step for a line the map draws faded, in that line's own colour and opacity. */ faded?: MapKeyPillFaded | null; /** Names the key where no card around it does. */ label?: string }) {
  const [word, ...more] = heading.split(' ');
  const columns = steps.length > 1 ? `repeat(${steps.length - 1}, minmax(max-content, 1fr)) max-content` : 'max-content';
  return (
    <div data-legend-pill data-legend-bar className={`${MAP_KEY_PILL} ${MAP_PILL_HEIGHT}`} {...(label ? { role: 'group', 'aria-label': label } : {})}>
      <p className={MAP_KEY_PILL_HEADING}>
        <span className="font-bold">{word}</span>{' '}
        <span>{more.length > 0 && <><span className="font-bold">{more.join(' ')}</span>{' '}</>}{unit}</span>
      </p>
      <div data-legend-colours className="grid flex-none" style={{ gridTemplateColumns: faded ? `${columns} max-content` : columns }}>
        {steps.map((step, i) => (
          <span key={step.label} data-legend-step={i} className={`${STEP} ${stepWeight(step.label)} ${faded ? STEP_BESIDE_FADED : ''} ${faded && i === steps.length - 1 ? FADED_FROM[faded.fitsFrom].lastColour : ''}`} style={{ background: step.color, color: readableTextOn(step.color) }}>
            <span data-legend-number={i}>{step.label}</span>
          </span>
        ))}
        {faded && (
          <span data-legend-step={steps.length} data-legend-faded className={`${STEP} ${STEP_BESIDE_FADED} ${FADED_FROM[faded.fitsFrom].step} last:max-[25.8125rem]:!pr-2 last:max-[24.3125rem]:!pr-1`} style={{ background: fadedFill(faded), color: readableTextOnFaded(faded.color, faded.opacity) ?? 'var(--text-primary)' }}>
            <span data-legend-number={steps.length} className="max-sm:leading-none"><TwoLinesOnPhones text={faded.label} /></span>
          </span>
        )}
      </div>
    </div>
  );
}
