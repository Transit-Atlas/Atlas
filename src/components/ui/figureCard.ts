import { KPI_TILE } from '../../apps/live/components/kpiTileStyle';

/** The plain figure card's look (FigureTile): its name, big figure and lines. The raised layer keeps an open explanation above the next card. */
export const FIGURE_CARD = {
  frame: 'relative min-w-0 has-[[role=tooltip]]:z-20',
  name: 'text-xs font-bold leading-5 text-[var(--text-muted)]',
  value: `${KPI_TILE.value} sm:text-4xl`,
  line: 'mt-1 text-xs leading-5 text-[var(--text-muted)]',
} as const;
