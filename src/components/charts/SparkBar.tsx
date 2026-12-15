import type { ReactNode } from 'react';
import { TRANSITION_INSTANT } from '../../styles';

/**
 * CIV-5771 (Ryan, of the MCP usage tiles: "why do they look so different from the sparklines in the cards which is what i
 * asked for"): the route card sparkline's own column and bar, shared, so a count tile draws exactly what the card draws.
 * HeadwaySparkline and SparkTile both render through these; neither draws its own bar.
 */

/** A bar's emphasis: the selected period, a lit (hovered) one, or the rest. */
export const SPARK_BAR_OPACITY = { active: 'opacity-90', lit: 'opacity-60', dim: 'opacity-40' } as const;

/** One column's box: the chart's height, the bar at its foot, and the hover highlight behind it. */
export function SparkColumnBox({ height, hovered = false, children }: { height: number; hovered?: boolean; children?: ReactNode }) {
  return (
    <div style={{ height }} className="relative flex items-end justify-center w-full">
      {hovered && <div data-testid="sparkline-hover-column" className="absolute inset-0 rounded-sm bg-[var(--bg-btn-hover)] pointer-events-none" />}
      {children}
    </div>
  );
}

/** One bar: its height and colour, the card's bar shape, full opacity while hovered. */
export function SparkBar({ height, color, shape, opacity, hovered = false }: { height: number; color: string; shape: string; opacity?: string; hovered?: boolean }) {
  return <div style={{ height, background: color }} className={`${shape} transition-[background,opacity] ${TRANSITION_INSTANT} ${hovered ? 'opacity-100' : opacity ?? ''}`} />;
}
