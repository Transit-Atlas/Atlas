import React from 'react';
import { Flag } from 'lucide-react';
import { FEATURES } from '../../../../shared/config';
import { REPORT_MODE_EVENT, type CardReportButtonHandle, type ReportReason } from './reportButton';
import { HOVER_TRANSITION } from '../../../styles';

/** The attribute that marks a row's name inside a FlaggableValue, so a click there uses its labelReason (#1844). */
export const FLAG_LABEL_PART = 'data-flag-label';

/**
 * Wraps a card value that can be clicked to report a problem after the card's report button has
 * activated report mode. The reason is pre-checked. Beta-gated (CARD_CLICK_TO_FLAG_ENABLED).
 */
export function FlaggableValue({ reason, labelReason, reportRef, children, className = 'inline-flex items-center gap-1' }: {
  reason: ReportReason;
  /** #1844: the reason for a click on the row's name (the part marked FLAG_LABEL_PART), e.g. a destination row's
   *  name pre-checks the name reason while its figure keeps `reason`. */
  labelReason?: ReportReason;
  reportRef: React.RefObject<CardReportButtonHandle | null>;
  children: React.ReactNode;
  /** Full control over layout — replaces the default `inline-flex items-center gap-1`, doesn't merge with it. */
  className?: string;
}) {
  const [reportModeActive, setReportModeActive] = React.useState(false);

  React.useEffect(() => {
    if (!FEATURES.cardClickToFlag) return;
    const onReportMode = (event: Event) => {
      const detail = (event as CustomEvent<{ reportRef: unknown; active: boolean }>).detail;
      if (detail?.reportRef === reportRef) setReportModeActive(detail.active);
    };
    window.addEventListener(REPORT_MODE_EVENT, onReportMode);
    return () => window.removeEventListener(REPORT_MODE_EVENT, onReportMode);
  }, [reportRef]);

  if (!FEATURES.cardClickToFlag || !reportModeActive) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={event => {
        const onLabel = labelReason && (event.target as HTMLElement).closest?.(`[${FLAG_LABEL_PART}]`);
        reportRef.current?.openWithReason(onLabel ? labelReason : reason);
      }}
      title={`Flag: ${reason}`}
      className={`group/flag rounded hover:bg-[var(--bg-btn-hover)] ${HOVER_TRANSITION} ${className}`}
    >
      {children}
      <Flag className="w-2.5 h-2.5 text-[var(--text-dim)] opacity-0 group-hover/flag:opacity-100 group-hover/flag:text-[var(--accent)] transition-opacity shrink-0" />
    </button>
  );
}
