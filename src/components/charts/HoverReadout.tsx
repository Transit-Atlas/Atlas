import type { ReactNode } from 'react';
import { CARD_NOTE } from '../../styles';

/**
 * CIV-6073 (Ryan, of the analytics charts: "Similar to the sparkline when i hover over these it hould do what the sparline on
 * route cards do"): what a chart says about the bar or point under the pointer, above the chart at its right edge. The route
 * card's chart, the daily-count cards and the analytics charts all show this one.
 */
export default function HoverReadout({ children, className = '', testId }: { children: ReactNode; className?: string; testId?: string }) {
  return <span className={`${CARD_NOTE} pointer-events-none ${className}`} data-testid={testId ?? 'hover-readout'}>{children}</span>;
}
