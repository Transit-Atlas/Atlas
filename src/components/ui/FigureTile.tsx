import type { ReactNode } from 'react';
import Card from './Card';
import { KPI_TILE } from '../../apps/live/components/kpiTileStyle';
import { ANALYTICS_COPY as C } from '../../../shared/analyticsReport';
import { signedPercentText } from '../../../shared/numberText';

/**
 * CIV-5591 (Ryan, 2026-12-14, on the site usage page's Overview tiles: "This is good - should we add smth like this to the mcp
 * page at the top too"): the key-figure tile, moved out of AnalyticsPage so the MCP Analytics page shows the same one.
 */

/** "+12% vs prior 28 days", or "None in prior 28 days" when the period before had none. */
export function changeLine(now: number, before: number, days: number): string {
  return before > 0 ? C.change(signedPercentText((now - before) / before), days) : C.noEarlier(days);
}

/**
 * One key figure: its name, the main period's figure, the shorter period's, and a line under them. CIV-5781: `period` names
 * the main figure's period under the name; `hint` is the figure's definition, shown on hover (the name is underlined dotted).
 */
export default function FigureTile({ name, value, shorter, note, period, hint }: { name: string; value: string; shorter?: string; note: string; period?: string; hint?: string }) {
  return (
    <Card tone="surface" padding="tight">
      <dt className="text-xs font-bold leading-5 text-[var(--text-muted)]">
        {hint ? <span title={hint} className="cursor-help underline decoration-dotted underline-offset-2">{name}</span> : name}
        {period && <span className="block font-normal">{period}</span>}
      </dt>
      <dd className={`${KPI_TILE.value} sm:text-4xl`}>{value}</dd>
      {shorter != null && <dd className="mt-1 text-xs leading-5 text-[var(--text-primary)]">{shorter}</dd>}
      <dd className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{note}</dd>
    </Card>
  );
}

/**
 * The tiles' layout: three counts across, then two (or, CIV-5781's site page, four) below. `topFour` (CIV-5812, Build stats'
 * four AI tools): four across the top on a computer, two by two below lg.
 */
export function FigureTiles({ top, bottom, bottomFour = false, topFour = false, bottomThree = false }: { top: ReactNode; bottom: ReactNode; bottomFour?: boolean; topFour?: boolean; /** CIV-5968: three across below on a computer (Build stats' six). */ bottomThree?: boolean }) {
  return (
    <dl className="mt-4 space-y-3">
      <div className={`grid gap-3 ${topFour ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-3'}`}>{top}</div>
      <div className={`grid grid-cols-2 gap-3${bottomFour ? ' lg:grid-cols-4' : bottomThree ? ' lg:grid-cols-3' : ''}`}>{bottom}</div>
    </dl>
  );
}
