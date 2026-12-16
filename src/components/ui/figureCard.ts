import { KPI_TILE } from '../../apps/live/components/kpiTileStyle';

/**
 * CIV-6071 (Ryan, of Build stats' Work and By day cards: "These cards look different in terms of the background etc"): the one
 * look of an internal page's figure card, plain (FigureTile) or with a bar per day (SparkTile): the shared surface Card, its
 * name, big figure and lines. The raised layer keeps an open explanation above the next card. Guard: figureCard-6071.
 */
export const FIGURE_CARD = {
  frame: 'relative min-w-0 has-[[role=tooltip]]:z-20',
  name: 'text-xs font-bold leading-5 text-[var(--text-muted)]',
  value: `${KPI_TILE.value} sm:text-4xl`,
  line: 'mt-1 text-xs leading-5 text-[var(--text-muted)]',
} as const;
