import type { ReactNode } from 'react';
import { TRANSITION_BASE } from '../../styles';

/**
 * CIV-4920 (Ryan: "The hover on here is not smmooth at all too"): a line that eases open and shut under what shows it
 * (Now's hint in the Time menu and the Time pills), so what sits below glides instead of jumping. It stays in the page
 * while shut: hidden from screen readers and out of the tab order.
 */
export default function Reveal({ open, className = '', children }: { open: boolean; className?: string; children: ReactNode }) {
  return (
    <div data-open={open ? 'true' : 'false'} aria-hidden={!open} inert={!open}
      className={`grid transition-[grid-template-rows,opacity] ${TRANSITION_BASE} motion-reduce:transition-none ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'} ${className}`.trim()}>
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}
