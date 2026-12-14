import React from 'react';
import { BACK_ARROW, backLinkLabel } from '../../shared/backLinks';
import { HOVER_TRANSITION } from '../styles';

// Every card's back control lives here, so cards can't drift apart (CIV-832, CIV-837).
// The rule: "← Back to " + where it goes, medium weight, above the card title. The words: shared/backLinks.ts (CIV-1462).

/** Text link above a card title that goes back one level: "← " + where it goes (CIV-832, CIV-837). */
/** `wrap`: the label wraps onto a second line instead of being cut short (CIV-5301: a card header with buttons beside it). */
export function CardBackLink({ onClick, children, wrap = false }: { onClick: () => void; children: React.ReactNode; wrap?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block max-w-full ${wrap ? 'text-left break-words' : 'truncate'} text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] ${HOVER_TRANSITION} leading-snug mb-0.5`}
    >
      {BACK_ARROW} {typeof children === 'string' ? backLinkLabel(children) : <>Back to {children}</>}
    </button>
  );
}
