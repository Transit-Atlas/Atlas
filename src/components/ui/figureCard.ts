import { KPI_TILE } from '../../apps/live/components/kpiTileStyle';

/**
 * CIV-6071 (Ryan, of Build stats' Work and By day cards: "These cards look different in terms of the background etc"): the one
 * look of an internal page's figure card, plain or with a bar per day (the one FigureTile): the shared surface Card, its
 * name, big figure and lines. The raised layer keeps an open explanation above the next card. Guard: figureCard-6071.
 * The figure never wraps (its unit sits smaller beside it); `line` carries no margin, so the tile can anchor it at the
 * card's foot when a sparkline row-mate makes the card taller.
 */
export const FIGURE_CARD = {
  frame: 'relative min-w-0 has-[[role=tooltip]]:z-20',
  name: 'whitespace-nowrap text-xs font-bold leading-5 text-[var(--text-muted)]',
  value: `${KPI_TILE.value} whitespace-nowrap sm:text-4xl`,
  /** A long figure (a source's name) set smaller, as tall as a count, so tiles in a row line up. */
  longValue: 'mt-1 text-xl font-black leading-9 tracking-tight whitespace-nowrap sm:leading-10',
  unit: 'text-lg font-bold text-[var(--text-muted)]',
  line: 'text-xs leading-5 text-[var(--text-muted)]',
} as const;
