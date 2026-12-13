import React from 'react';
import { CardBackLink } from '../../CardBack';
// The section label lives in styles.ts with the other shared text styles (CIV-395), so non-card panels use it too.
import { CARD_SECTION, HOVER_TRANSITION } from '../../../styles';
import { CARD_EYEBROW, CARD_TITLE } from './cardStyles';

export function CardEyebrow({
  children,
  onClick,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  if (onClick) {
    return (
      <button
        onClick={onClick}
        className={`${CARD_EYEBROW} hover:text-[var(--accent)] ${HOVER_TRANSITION} text-left block ${className}`}
      >
        {children}
      </button>
    );
  }
  return <p className={`${CARD_EYEBROW} truncate ${className}`}>{children}</p>;
}

export function CardTitle({
  children,
  onClick,
  clamp = false,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  clamp?: boolean;
  className?: string;
}) {
  const cls = `${CARD_TITLE}${clamp ? ' line-clamp-2' : ''} ${className}`;
  if (onClick) {
    return (
      <button onClick={onClick} className={`${cls} hover:text-[var(--accent)] ${HOVER_TRANSITION} text-left mb-1.5 block`}>
        {children}
      </button>
    );
  }
  return <h3 className={`${cls} mb-2`}>{children}</h3>;
}

/** Agency eyebrow + primary title — route cards, single-agency stop headers. */
export function SidebarCardHeader({
  eyebrow,
  title,
  onEyebrowClick,
  titleClamp = false,
  back,
}: {
  eyebrow?: string | null;
  /** Text, or a route title drawn by RouteTitleName. */
  title: React.ReactNode;
  onEyebrowClick?: () => void;
  titleClamp?: boolean;
  /** The card's back link, above the eyebrow. */
  back?: { to: string; onClick: () => void };
}) {
  return (
    <div className="flex-1 min-w-0">
      {back && <CardBackLink onClick={back.onClick}>{back.to}</CardBackLink>}
      {eyebrow && <CardEyebrow onClick={onEyebrowClick}>{eyebrow}</CardEyebrow>}
      <CardTitle clamp={titleClamp} className={eyebrow || back ? 'mb-0' : 'mb-2'}>{title}</CardTitle>
    </div>
  );
}

/** A small dim section label. `flush` drops the gap below it, for a label that shares a row with a link
 *  (a margin class passed in `className` does not win over the built-in gap). */
export function CardSectionLabel({ children, flush = false, className = '' }: { children: React.ReactNode; flush?: boolean; className?: string }) {
  return <div className={`${CARD_SECTION}${flush ? '' : ' mb-2'} ${className}`}>{children}</div>;
}

export function CardDivider({ className = '' }: { className?: string }) {
  return <div className={`border-t border-[var(--border-primary)] opacity-30 ${className}`} />;
}
