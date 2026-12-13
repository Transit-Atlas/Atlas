import React from 'react';
import { CARD_LIST_ROUTE } from './cardStyles';
import { HeadwayBadge } from './badges';
import { keyboardFocusHover } from '../RouteDirectionRow';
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
  const labelCls = `${CARD_LIST_ROUTE} block text-left w-full`;
  return (
    // The badge lines up with the label's first line, as on the route card's rows (CIV-918).
    <div
      className={`flex justify-between gap-2 items-start transition-opacity ${TRANSITION_FAST} ${dimmed ? 'opacity-35' : ''}`}
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
    >
      <div className="flex-1 min-w-0">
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
        ? <span className="text-xs font-black text-[var(--text-primary)] leading-snug shrink-0 whitespace-nowrap">{text}</span>
        : headway != null && <HeadwayBadge headway={headway} live={live} suffix={headwaySuffix} />}
    </div>
  );
}
