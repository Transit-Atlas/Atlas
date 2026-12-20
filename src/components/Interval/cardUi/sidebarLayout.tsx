import React from 'react';
import { CARD_NOTE, PANEL_ENTER_LEFT } from '../../../styles';
import { CardSectionLabel } from './headers';

/** Sidebar panel shell — stop card, route card (#103). */
export function SidebarCardShell({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`mb-5 ${PANEL_ENTER_LEFT} ${className}`}>{children}</div>;
}

export function SidebarCardHeaderBlock({ children }: { children: React.ReactNode }) {
  return <div className="mb-1">{children}</div>;
}

export function SidebarCardList({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`space-y-3 ${className}`}>{children}</div>;
}

export function SidebarCardListRows({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`space-y-2 ${className}`}>{children}</div>;
}

/** What sits at the right end of a section's heading line: the chart's own period label style (HoveredPeriodName, CARD_NOTE). */
export function SectionHeaderEnd({ children }: { children: React.ReactNode }) {
  return <span className={`${CARD_NOTE} ml-auto whitespace-nowrap`} data-testid="section-header-end">{children}</span>;
}

export function SidebarCardSection({ label, lead, aside, end, first = false, children }: { label?: string; /** Before the label, on its line (Studio's Live status dot, as main Live's heading has it; CIV-6382). */ lead?: React.ReactNode; /** The card's first section: no line over it. */ first?: boolean; /** On the line under the label (Live's SectionNotes). */ aside?: React.ReactNode; /** At the right end of the label's line (Live's time of day, CIV-3159). */ end?: React.ReactNode; children: React.ReactNode }) {
  // With a lead the label is flush (no bottom margin of its own), so the dot centres on the word itself; the row keeps the margin.
  const text = label && <CardSectionLabel flush={!!lead} className={aside || end ? 'mb-0 whitespace-nowrap' : lead ? 'whitespace-nowrap' : undefined}>{label}</CardSectionLabel>;
  const heading = label && lead ? <div className={`flex items-center gap-2 ${aside || end ? '' : 'mb-2'}`}>{lead}{text}</div> : text;
  return (
    <div className={first ? '' : 'mt-3 pt-3 border-t border-[var(--border-primary)]'}>
      {/* The heading on its own line, never wrapped, the time of day at its right end (SectionHeaderEnd), or under it where both don't fit; the aside (Live's
          SectionNotes) on the line under it (CIV-3159: Ryan, "The placement of 'both directions' differs so much lol"). */}
      {label && end ? <div className={`flex flex-wrap items-baseline justify-between gap-x-2 ${aside ? '' : 'mb-2'}`}>{heading}<SectionHeaderEnd>{end}</SectionHeaderEnd></div> : heading}
      {aside && <div className="mb-2">{aside}</div>}
      <SidebarCardListRows>{children}</SidebarCardListRows>
    </div>
  );
}
