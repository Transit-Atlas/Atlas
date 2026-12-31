import React from 'react';
import type { EstimatedTimes } from './cardUi/estimatedTimes';
import { heldRowStyles, type HeldSize } from '../../utils/heldLayout';
import { ChevronRight } from 'lucide-react';
import { frequencyShown, frequencyText } from '../../../shared/frequencyDisplay';
import { FLAG_LABEL_PART, HeadwayBadge, LimitedBadge, twoPart } from './cardUi';
// CIV-5626: keyboardFocusHover lives in cardUi (cardUi imported it back from this file, a cycle).
import { keyboardFocusHover } from './cardUi/focusHover';
import { CARD_ROW_WRAPS, CARD_WRAPPED_WORDS } from './cardUi/cardStyles';
import RouteRowName from '../RouteRowName';
import { keepLastWord } from '../../utils/keepLastWord';
import { IRREGULAR_PERIOD_SHORT_LABEL } from '../../../shared/noticeCopy';
import { CARD_NOTICE, CURSOR_POINTER, LIST_ROW_DIM, TRANSITION_FAST } from '../../styles';

interface Props {
  label: string;
  /** In a route list: the route's number and name, drawn as the list rule says ("**504** King", CIV-928) in place of `label`.
   *  Direction rows ("to Broadview") leave it out. */
  routeName?: { shortName: string; name?: string | null };
  /** A short note at the end of the route's name line, in the dim row style (Studio's Schedules: the time of day its
   *  figures are from, CIV-2057). */
  routeNameNote?: string;
  /** The label's weight: bold by default; 'regular' for a destination row on the route and stop cards (CIV-918:
   *  bold only for what you scan for, the route number and the frequency). */
  labelWeight?: 'bold' | 'regular';
  /** Keep the label on one line, cut with an ellipsis and named in full on hover, so the badge always fits
   *  beside it (the stop and route cards' destination rows, CIV-918). It keeps 6rem, so a long value
   *  ("every 12 min until 9:37 AM") never squeezes it to a bare ellipsis. */
  singleLine?: boolean;
  /** The value keeps to the right edge when the row wraps it onto a line of its own (Compare, CIV-844). */
  valueEnd?: boolean;
  /** The label keeps its own one-line width (no 6rem floor), so a value fits beside a short label ("Last stop passed") before it wraps
   *  (the Live vehicle card, CIV-2033). */
  labelFit?: boolean;
  /** A long value (words such as "every 60 min until 5:05 PM") goes on a line of its own at the right, under the
   *  whole destination name, as Compare's irregular-period rows do (CIV-1143, Ryan 2026-10-30), never "to Centrepoi…". */
  wrapLongValue?: boolean;
  /** CIV-3973: with wrapLongValue, a figure that doesn't fit beside the name goes on a line of its own at the left
   *  ('start') instead of the right ('end', the default; CIV-3040). Set only by CardFigureRow, for every card row at once. */
  wrappedValueSide?: 'start' | 'end';
  // Regular service
  headway?: number | null;
  colorHeadway?: number | null;
  /** A fixed headway dot colour (HeadwayBadge dotColor). */
  dotColor?: string;
  headwayLabel?: string;
  trunkHeadway?: number | null;  // for range display (every 6–12 min)
  headwaySuffix?: string;
  /** The suffix's colour (HeadwayBadge suffixTone). */
  headwaySuffixTone?: 'dim' | 'negative' | 'positive';
  subLabel?: string;
  /** A figure at the right of the label's line ("3 vehicles"), where the regular card puts its frequency; Live's rows
   *  (Ryan, 2026-11-27: the vehicles on the first line, "why would there be a dot here if the number of vehicles is right justified"). */
  labelEnd?: string;
  /** The value on its own line under the label, at the right: Live's rows read "to Keele · 3 vehicles" over "9–13 min apart now" (CIV-3158; words CIV-5469). */
  valueBelow?: boolean;
  /** A line under the value, right-aligned in normal weight: Live's timetable line under its bold live line (CIV-3158). */
  valueNote?: string;
  /** Text after the sub-label that always stays whole ("· 484 m away"); the sub-label shortens before it does (#1154). */
  subLabelTrailing?: string;
  /** The sub-label's weight: bold by default; 'medium' (the summary weight) for a stop name and distance (CIV-923). */
  subLabelWeight?: 'bold' | 'medium';
  live?: boolean;
  // Limited service
  limited?: boolean;
  /** Words for a row with no number; "Irregular" unless the caller gives its own (History's "limited", CIV-7451). */
  limitedLabel?: string;
  // Filtering
  dimmed?: boolean;
  // Branch map highlight (#96)
  onHoverStart?: () => void;
  onHoverEnd?: () => void;
  branchHovered?: boolean;
  branchDimmed?: boolean;
  onClick?: () => void;
  /** While the sparkline is hovered: keep the row's pre-hover size so the card does not jump. */
  holdLayout?: boolean;
  /** Where the size before pointing is kept, when another copy of this row reads it too; else the row keeps its own. */
  heldSize?: React.RefObject<HeldSize | null>;
  /** A trailing chevron: the row opens a list (Live's direction rows). Off by default. */
  chevron?: boolean;
  /** Any other figure at the right end of the row, in place of a frequency (Live's vehicle delay). */
  value?: React.ReactNode;
  /** CIV-6221: the stop card's rows where the stop's times are ones Atlas worked out: each clock time reads "about" with its explanation. */
  estimatedTimes?: EstimatedTimes;
}


/**
 * Single direction row in the route card panel.
 * Owns label color, headway display, and limited-service variants
 * so there's one place to change instead of hunting across SidebarControls.
 */
/** Longer than this, a value counts as long: a plain value or range ("every 60–120 min", 16) stays beside the name. */
export const LONG_VALUE_CHARS = 16;

export default function RouteDirectionRow({ label, routeName, routeNameNote, labelWeight = 'bold', singleLine: singleLineProp = false, valueEnd: valueEndProp = false, labelFit = false, wrapLongValue = false, wrappedValueSide = 'end', headway, colorHeadway, dotColor, headwayLabel, trunkHeadway, headwaySuffix, headwaySuffixTone, subLabel, subLabelTrailing, subLabelWeight = 'bold', labelEnd, valueBelow = false, valueNote, live, limited, limitedLabel = IRREGULAR_PERIOD_SHORT_LABEL, dimmed, onHoverStart, onHoverEnd, branchHovered, branchDimmed, onClick, heldSize: heldSizeProp, holdLayout = false, chevron = false, value, estimatedTimes = false }: Props) {
  const interactive = !!(onHoverStart && onHoverEnd);
  const clickable = !!onClick;
  const faded = dimmed || branchDimmed;
  const range = frequencyShown(trunkHeadway, headway);
  const showRange = range?.top != null;
  const rangeText = range?.top != null ? frequencyText(range.value, range.top, 'about') : null;
  const hasValueCell = limited || (headway != null && !showRange) || !!rangeText || value != null;
  const valueWords = limited ? limitedLabel : rangeText ?? (headway != null ? headwayLabel : undefined);
  const rowRef = React.useRef<HTMLDivElement>(null);
  const valueRef = React.useRef<HTMLSpanElement>(null);
  // CIV-1465 (Ryan, 2026-11-13: "same as the other one i thin split it into 2 lines"): a long value in two parts ("every
  // 60 min" / "until 5:05 PM") stays in the value column on two right-aligned lines, the list rule (CIV-1300).
  // CIV-3040 (Ryan, 2026-11-26, pick 1): the destination stays on line 1; a reading that doesn't fit beside it wraps to line 2, right-aligned.
  // CIV-3158 critic: with a figure at the label's end ("11 vehicles"), the label takes the rest of line 1 (basis 0) and wraps inside it,
  // so the count never drops to line 2.
  // A schedule-only Live row (valueNote and no value cell) wraps too, so its note takes a line of its own under "to Queens
  // Quay · 4 vehicles", never squeezing line 1 (CIV-3158 critic).
  const fitOrBelow = (wrapLongValue || valueBelow) && (hasValueCell || !!valueNote);
  const twoLineValue = wrapLongValue && !limited && headway != null && !showRange && twoPart(headwayLabel) && !fitOrBelow;
  const longValue = wrapLongValue && !twoLineValue && !fitOrBelow && (valueWords?.length ?? 0) > LONG_VALUE_CHARS;
  // CIV-1165 (Ryan, 2026-11-13: "i wonder if instead we should wrap the destination text if needed", then "1"): a destination
  // name is never cut. With a short value the value stays on the row's first line at the right and the name wraps onto a
  // second line beneath itself, as in the route lists.
  const wrapName = wrapLongValue && !longValue && !fitOrBelow;
  const singleLine = singleLineProp && !longValue && !wrapName && !fitOrBelow;
  const valueEnd = valueEndProp || longValue;
  // CIV-3973: a figure wrapped onto line 2 keeps to the left; beside the name it still sits at the right (the name grows).
  const wrappedRight = fitOrBelow && wrappedValueSide === 'end';
  // CIV-1300: a route list row (number and name) keeps its value in the right-hand column, a long value on two lines.
  const listRow = !!routeName;
  // A list row's name never splits mid-word beside a long value ("100 Flemingd" / "on Park" beside "every 5 min until
  // 9:45 AM, then every 8 min"): it is never narrower than its longest word, and the value column gives way instead.
  const labelMinWidth = listRow ? 'min-w-[max(6rem,min-content)]' : labelFit ? 'min-w-max' : 'min-w-[6rem]';
  // Measured only while not held, so the held size is always the pre-hover layout.
  const ownSize = React.useRef<HeldSize | null>(null);
  const heldSize = heldSizeProp ?? ownSize;
  React.useLayoutEffect(() => {
    if (holdLayout || !rowRef.current) return;
    heldSize.current = {
      rowHeight: rowRef.current.getBoundingClientRect().height,
      valueWidth: valueRef.current?.getBoundingClientRect().width ?? 0,
    };
  });
  const held = heldRowStyles(holdLayout, heldSize.current);

  return (
    <div
      ref={rowRef}
      style={held.row}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.(); } } : undefined}
      className={`text-xs transition-opacity ${TRANSITION_FAST} rounded-lg -mx-1 px-1 py-0.5 ${faded ? 'opacity-35' : ''} ${interactive || clickable ? CURSOR_POINTER : ''} ${branchHovered ? 'bg-[var(--bg-hover)] opacity-100' : ''} ${clickable ? 'hover:text-[var(--accent)]' : ''}`}
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
      {...keyboardFocusHover(onHoverStart, onHoverEnd)}
    >
      <div className={`flex ${singleLine || listRow || wrapName ? (listRow ? 'narrow-large-text:flex-wrap' : '') : fitOrBelow ? CARD_ROW_WRAPS : 'flex-wrap'} items-start justify-between gap-2`}>
        <span
          className={`${labelWeight === 'regular' ? 'font-normal' : 'font-bold'} ${labelEnd && fitOrBelow ? 'flex-1 basis-0' : fitOrBelow ? 'flex-auto' : 'flex-1'} ${labelMinWidth} ${longValue ? 'basis-full' : listRow ? 'narrow-large-text:basis-full' : ''} ${singleLine ? 'truncate' : 'break-words'} leading-snug ${clickable ? '' : 'text-[var(--text-primary)]'}`}
          title={singleLine ? label : undefined}
          {...{ [FLAG_LABEL_PART]: '' }}
        >
          {routeName ? <><RouteRowName shortName={routeName.shortName} name={routeName.name} />{routeNameNote && <span className={`${LIST_ROW_DIM} ml-1.5`}>{routeNameNote}</span>}</> : singleLine ? label : keepLastWord(label)}
        </span>
        {labelEnd && <span className="ml-auto shrink-0 whitespace-nowrap font-black text-[var(--text-primary)]">{labelEnd}</span>}
        {/* A row whose value sits on lines of its own keeps its chevron on the first line, after the vehicles ("3 vehicles ›"),
            never alone under the value (CIV-3158 follow-up). */}
        {chevron && valueBelow && <ChevronRight aria-hidden="true" data-testid="row-chevron" className="w-3 h-3 self-center text-[var(--text-dim)] shrink-0" />}
        {hasValueCell && <span ref={valueRef} style={held.value} className={`inline-flex items-center justify-end gap-2 min-w-0 ${valueEnd || wrappedRight ? CARD_WRAPPED_WORDS : listRow ? 'narrow-large-text:ml-auto' : ''} ${valueBelow ? 'basis-full' : ''}`}>
          {limited && <LimitedBadge label={limitedLabel} estimatedTimes={estimatedTimes} />}
          {!limited && headway != null && !showRange && (
            <HeadwayBadge headway={headway} colorHeadway={colorHeadway} dotColor={dotColor} live={live} suffix={headwaySuffix} suffixTone={headwaySuffixTone} label={headwayLabel} stacked={listRow || twoLineValue} estimatedTimes={estimatedTimes} />
          )}
          {/* The trunk-to-branch range ("every 15–54 min") is the shared badge (CIV-1000), coloured by its slower number, never
              the main stretch's: it must never look better than riders get (Ryan, CIV-1447). Where the row has its own colour
              number (the filter's, as a one-number row uses), the slower of the two, so a range never looks better than that row would. */}
          {!limited && rangeText && <HeadwayBadge headway={headway!} colorHeadway={Math.max(headway!, colorHeadway ?? headway!)} label={rangeText} estimatedTimes={estimatedTimes} />}
          {value}
        </span>}
        {/* Under the value (a live line, or a row with its vehicles on line 1); else on line 1 at the right, as a shared
            stretch's "scheduled 3 min apart" sits where a destination row's figure does (CIV-3158 critic). */}
        {valueNote && <span className={`${CARD_NOTICE} leading-snug ${hasValueCell || valueBelow ? 'basis-full text-right' : 'ml-auto whitespace-nowrap'}`} data-testid="row-value-note">{valueNote}</span>}
        {chevron && !valueBelow && <ChevronRight aria-hidden="true" data-testid="row-chevron" className="w-3 h-3 text-[var(--text-dim)] shrink-0" />}
      </div>
      {subLabel && (subLabelTrailing ? (
        <span className={`text-xs ${subLabelWeight === 'medium' ? 'font-medium' : 'font-bold'} text-[var(--text-dim)] flex min-w-0 mt-0.5`}>
          <span className="truncate min-w-0">{subLabel}</span>
          <span className="shrink-0 whitespace-pre">{subLabelTrailing}</span>
        </span>
      ) : (
        <span className={`text-xs ${subLabelWeight === 'medium' ? 'font-medium' : 'font-bold'} text-[var(--text-dim)] block mt-0.5 truncate`}>{subLabel}</span>
      ))}
    </div>
  );
}
