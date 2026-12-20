import React from 'react';
import HintLabel from '../../ui/HintLabel';
import { ESTIMATED_TIME_HINT, ESTIMATED_TIME_PREFIX } from '../../../../shared/noticeCopy';
import { clockTimeMatcher } from '../../../../shared/timeText';

/**
 * CIV-6221 (Ryan, 2026-12-20, picked 1): where a stop's times are ones Atlas worked out, each clock time in the card's words
 * ("every 29 min until 8:04 PM") reads "about 8:04 PM", dotted, with the shared explanation. The words are split on the
 * clock times clockTime writes; everything else stays as it is.
 */
export function markEstimatedTimes(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(clockTimeMatcher())) {
    if (m.index > from) parts.push(text.slice(from, m.index));
    parts.push(
      <HintLabel key={m.index} hint={ESTIMATED_TIME_HINT}>
        <span className="whitespace-nowrap">{ESTIMATED_TIME_PREFIX}{m[0]}</span>
      </HintLabel>,
    );
    from = m.index + m[0].length;
  }
  if (parts.length === 0) return text;
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/** The words as the badges show them: one string, or with its clock times marked where the stop's times are estimated. */
export const badgeWords = (text: string, estimatedTimes: boolean | undefined, wrap: (t: string) => string = t => t): React.ReactNode =>
  estimatedTimes ? markEstimatedTimes(wrap(text)) : wrap(text);
