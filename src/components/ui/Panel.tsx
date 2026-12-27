import type { ComponentProps, HTMLAttributes, ReactNode, Ref } from 'react';
import { useCompareCardTop } from '../../context/SidebarFrame';
import { FLOATING_CARD, PANEL_BODY, SIDEBAR_CARD_SURFACE, PANEL_ENTER, PANEL_TITLE, PANEL_TITLE_BAR, SIDEBAR_CARD, SIDEBAR_CARD_MAX_H, SIDEBAR_PANEL_WIDTH, sidebarFrameStyle } from '../../styles';

interface PanelProps extends ComponentProps<'div'> {
  /** Anchor below the search bar on the left, at the shared sidebar card width and height (needs --sidebar-left). */
  sidebar?: boolean;
  /** The sidebar cards' surface without the placement: a card stacked inside a sidebar slot. */
  sidebarSurface?: boolean;
  /** Play the shared entrance animation. */
  enter?: boolean;
}

/**
 * A data card in the left sidebar slot (agency card, on-demand card, Near you): the sidebar Panel with the shared
 * entrance, framed beside the search bar, and the report flag's anchor (CIV-5214: one copy for all three).
 */
export function SidebarReportPanel({ ref, sidebarLeft, searchBarWidth, children }: { ref?: Ref<HTMLDivElement>; sidebarLeft?: number; searchBarWidth?: number; children: ReactNode }) {
  return (
    // CIV-7391: the card can take keyboard focus (useCardFocus), with no ring of its own.
    <Panel ref={ref} tabIndex={-1} className="outline-none" data-report-anchor="true" sidebar enter style={sidebarFrameStyle(sidebarLeft, searchBarWidth)}>
      {children}
    </Panel>
  );
}

/** Floating glass card that clips its children and stacks them in a column. Title bar and body are the shared sections. */
export default function Panel({ sidebar = false, sidebarSurface = false, enter = false, className = '', style, ...rest }: PanelProps) {
  const compareTop = useCompareCardTop();
  const classes = [
    sidebar ? `${SIDEBAR_CARD} ${SIDEBAR_PANEL_WIDTH} ${SIDEBAR_CARD_MAX_H}` : '',
    sidebar || sidebarSurface ? SIDEBAR_CARD_SURFACE : FLOATING_CARD,
    'flex flex-col overflow-hidden',
    enter ? PANEL_ENTER : '',
    className,
  ].filter(Boolean).join(' ');
  // #1792: in Compare a sidebar card opens below map A's filter pill, at the same left edge.
  let placed = style;
  if (sidebar && compareTop != null) {
    const { top, maxHeight } = sidebarFrameStyle(null, undefined, { top: compareTop });
    placed = { ...style, top, maxHeight };
  }
  return <div className={classes} style={placed} {...rest} />;
}

/** The panel's top bar. With `title` it draws the shared heading: an optional icon, the title, and an action (a report flag) at the right end. */
export function PanelTitleBar({ className = '', title, icon, action, children, ...rest }: HTMLAttributes<HTMLDivElement> & {
  title?: ReactNode;
  icon?: ReactNode;
  /** Pulled up so it does not make the bar taller. */
  action?: ReactNode;
}) {
  return (
    <div className={className ? `${PANEL_TITLE_BAR} ${className}` : PANEL_TITLE_BAR} {...rest}>
      {title != null ? (
        <>
          {icon}
          <span className={PANEL_TITLE}>{title}</span>
          {action && <div className="ml-auto -my-1">{action}</div>}
        </>
      ) : children}
    </div>
  );
}

export function PanelBody({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={className ? `${PANEL_BODY} ${className}` : PANEL_BODY} {...rest} />;
}
