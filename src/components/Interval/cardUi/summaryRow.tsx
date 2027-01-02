import React from 'react';
import { CARD_LIST_ROUTE, CARD_ROW_WRAPS, CARD_WRAPPED_WORDS } from './cardStyles';
import { HeadwayBadge } from './badges';
import { keyboardFocusHover } from './focusHover';
import { TRANSITION_FAST } from '../../../styles';

/** Route label + headway on one row (stop card groups). */
export function CardSummaryRow({
  label,
  onClick,
  headway,
  live,
  headwaySuffix,
  below,
  text,
  onHoverStart,
  onHoverEnd,
  dimmed,
}: {
  label: React.ReactNode;
  onClick?: () => void;
  headway?: number | null;
  live?: boolean;
  headwaySuffix?: string;
  below?: React.ReactNode;
  /** Words in place of the headway badge (#934 part-period: "every 12 min until 9:37 AM"). */
  text?: string;
  /** The map hover, as on a direction row (CIV-1053): the route stands out on the map. */
  onHoverStart?: () => void;
  onHoverEnd?: () => void;
  /** Another row is hovered: fade, as a direction row does. */
  dimmed?: boolean;
}) {
  const labelCls = `${CARD_LIST_ROUTE} block text-left`;
  return (
    // The badge lines up with the label's first line, as on the route card's rows (CIV-918).
    // CIV-7526: the name still wraps beside its words, but is never narrower than its longest word; words with no room left go under it, never over
    // it (TTC 501 at Humber Loop, overnight: "8 trips from 2–4 AM and 5–6 AM" printed over "Queen").
    <div
      className={`flex ${CARD_ROW_WRAPS} justify-between gap-2 items-start transition-opacity ${TRANSITION_FAST} ${dimmed ? 'opacity-35' : ''}`}
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
    >
      <div className="flex-1 min-w-min flex flex-col">
        {onClick ? (
          <button type="button" onClick={onClick} className={`${labelCls} hover:text-[var(--accent)]`} {...keyboardFocusHover(onHoverStart, onHoverEnd)}>
            {label}
          </button>
        ) : (
          <span className={labelCls}>{label}</span>
        )}
        {below}
      </div>
      {text != null
        ? <span className={`text-xs font-black text-[var(--text-primary)] leading-snug text-right min-w-0 ${CARD_WRAPPED_WORDS}`}>{text}</span>
        : headway != null && <HeadwayBadge headway={headway} live={live} suffix={headwaySuffix} />}
    </div>
  );
}
