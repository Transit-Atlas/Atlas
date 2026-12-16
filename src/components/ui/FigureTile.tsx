import { Children, useState, type ReactNode } from 'react';
import Card from './Card';
import HintLabel from './HintLabel';
import LegendItem from './LegendItem';
import { FIGURE_CARD } from './figureCard';
import { ANALYTICS_COPY as C } from '../../../shared/analyticsReport';
import { monthDay } from '../../../shared/dateText';
import { FALLBACK_GREY } from '../../../shared/rules/colours';
import { sparklineFloorHeight } from '../../../shared/hourChartModel';
import { signedPercentText } from '../../../shared/numberText';
import { SPARK_BAR_OPACITY, SparkBar, SparkColumns } from '../charts/SparkBar';
import HoverReadout from '../charts/HoverReadout';
import { ACTIVE_BG, FADED_OPACITY, useActivePart } from '../charts/useActivePart';
import { CARD_BAR_SHAPE } from '../Interval/TripTimeStrip';
import { SPARKLINE_CARD_HEIGHT } from '../Interval/HeadwaySparkline';

/**
 * The one internal figure tile (CIV-5591's key-figure tile and CIV-5530's daily-count tile, now one): its name (with its
 * hover hint), its figure, one short line, and optionally a bar per day in the route card's sparkline shape. The shared
 * card look is FIGURE_CARD (CIV-6071). charts/SparkTile is now only a thin adapter over this tile, kept for
 * BuildStatsPage until that page migrates to this API.
 */

/** "+12% vs prior 28 days", or "None in prior 28 days" when the period before had none. */
export function changeLine(now: number, before: number, days: number): string {
  return before > 0 ? C.change(signedPercentText((now - before) / before), days) : C.noEarlier(days);
}

/** One day on a tile's sparkline: the day (YYYY-MM-DD, named in its hover text), its figure, and optionally its stacked parts. */
export interface SparkDay {
  date: string;
  value: number;
  /** CIV-5971: the day's bar stacked in parts (summing to `value`), bottom first; each part's colour from `parts`. */
  parts?: readonly number[];
}

/** CIV-5971: a stacked sparkline's parts, in stacking order (bottom first): legend words and colour. */
export interface SparkPart { label: string; color: string }

/** A tile's optional bar-per-day chart, in the route card's sparkline shape (SparkColumns, CIV-5976). */
export interface FigureSparkline {
  days: readonly SparkDay[];
  /** A bar's hover and screen-reader words ("Dec 13: 3"). */
  dayText: (day: SparkDay) => string;
  /** CSS colour (a token); the brand colour by default. */
  color?: string;
  /** Stacks each day's bar by these parts, with a legend under the dates. */
  parts?: readonly SparkPart[];
}

// CIV-5526 (Ryan: "Why do the sparklines look slightly different than in the route card"): the card's height, bar, gap and floor.
const H = SPARKLINE_CARD_HEIGHT;

/**
 * One key figure: its name, its figure (never wrapping; a figure cut at a narrow tile width has its full text on
 * hover, and `unit` sits smaller beside it on the same line), one short line under it, and optionally a sparkline. The
 * line anchors at the card's foot when there is no sparkline below it, so a plain tile stretched beside a sparkline
 * tile does not leave its box half empty at the bottom.
 */
export default function FigureTile({ name, value, unit, note, hint, sparkline, shorter }: {
  name: string;
  value: string;
  /** The figure's unit ("min"), shown smaller beside it on the same line. */
  unit?: string;
  /** One short line under the figure. */
  note?: string;
  /** What the figure counts, shown on hover, focus or tap of its name (HintLabel). */
  hint?: string;
  /** A bar per day under the line. */
  sparkline?: FigureSparkline;
  /** Compat for BuildStatsPage's tool tiles (the word "tokens" under the figure) until that page migrates. */
  shorter?: string;
}) {
  const days = sparkline?.days ?? [];
  const parts = sparkline?.parts;
  const color = sparkline?.color ?? 'var(--color-brand)';
  const top = Math.max(1, ...days.map(d => d.value));
  // The legend picks a part, as every chart's does (VISUAL.md): the others fade in every bar.
  const { active, clear, faded, partEvents } = useActivePart();
  const [hovered, setHovered] = useState<string | null>(null);
  const hoveredDay = days.find(d => d.date === hovered);
  // A narrow tile can cut a short figure too (a source name, or a count like "12,345" four across), so the full text is always on hover.
  const valueTitle = unit ? `${value} ${unit}` : value;
  return (
    <Card as="figure" tone="surface" padding="tight" className={`m-0 flex h-full flex-col ${FIGURE_CARD.frame}`}>
      <figcaption className={FIGURE_CARD.name}>{hint ? <HintLabel hint={hint}>{name}</HintLabel> : name}</figcaption>
      <p className={`m-0 flex items-baseline gap-x-1.5 ${FIGURE_CARD.value}`}>
        <span className="min-w-0 truncate" title={valueTitle}>{value}</span>
        {unit && <span className={`shrink-0 ${FIGURE_CARD.unit}`}>{unit}</span>}
      </p>
      {shorter != null && <p className="m-0 mt-1 text-xs leading-5 text-[var(--text-primary)]">{shorter}</p>}
      {note && <p className={`m-0 ${sparkline ? 'mt-1' : 'mt-auto pt-1'} ${FIGURE_CARD.line}`}>{note}</p>}
      {sparkline && (
        <>
          {/* The route card's bar row (SparkColumns), a column per day across the whole card (CIV-5976; Ryan: "so they look less
              empty"). The day under the pointer lights its column and is named above the bars, as an hour is on the card (CIV-6073);
              a day with none keeps a short grey mark, so the row reads as days. */}
          <div className={`relative ${note ? 'mt-auto' : 'mt-1'} pt-5`}>
            {hoveredDay && <HoverReadout className="absolute right-0 top-0 max-w-full truncate">{sparkline.dayText(hoveredDay)}</HoverReadout>}
            <SparkColumns height={H} listLabel={name} onHover={k => setHovered(k as string | null)}
              columns={days.map(d => ({
                key: d.date,
                text: sparkline.dayText(d),
                hovered: hovered === d.date,
                bar: d.value <= 0 ? <SparkBar height={sparklineFloorHeight(H)} color={FALLBACK_GREY} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.dim} />
                  : parts && d.parts
                  ? <div className="flex w-full flex-col-reverse items-center gap-px">{d.parts.map((v, i) => v > 0 && parts[i] && (
                      <div key={parts[i].label} className="flex w-full justify-center transition-opacity" style={faded(parts[i].label) ? { opacity: FADED_OPACITY } : undefined}><SparkBar height={Math.max(sparklineFloorHeight(H), (v / top) * H)} color={parts[i].color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} /></div>
                    ))}</div>
                  : <SparkBar height={Math.max(sparklineFloorHeight(H), (d.value / top) * H)} color={color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} />,
              }))} />
          </div>
          {days.length > 1 && (
            <div className="flex justify-between mt-1 text-xs text-[var(--text-dim)] whitespace-nowrap" aria-hidden="true">
              <span>{monthDay(days[0].date) ?? days[0].date}</span><span>{monthDay(days[days.length - 1].date) ?? days[days.length - 1].date}</span>
            </div>
          )}
          {parts && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              {parts.map(p => (
                <button key={p.label} type="button" {...partEvents(p.label)} onMouseLeave={clear} style={active === p.label ? { background: ACTIVE_BG } : undefined}
                  className="-mx-1.5 cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 text-inherit focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
                  <LegendItem color={p.color}>{p.label}</LegendItem>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** The wide column counts the one grid tries, widest first. */
const FIGURE_GRID_WIDE_COLUMNS = [4, 3, 2] as const;

/**
 * The tiles' one layout: even columns by count, so no last row holds a lone tile (stretched, or beside a gap) at phone
 * or wider widths. On a phone: two columns when the count is even, one (full-width tiles) when it is not. Wider: the
 * widest of 4/3/2 columns that divides the count, else the widest that leaves no lone tile. A count where 4, 3 and 2
 * all leave one over (13, 25, ...: one more than a multiple of 12) falls back to 5 columns, which leaves none over
 * until 61. CSS grid stretches every tile to its row's height.
 */
export function figureGridColumns(n: number): { phone: number; wide: number } {
  if (n <= 1) return { phone: 1, wide: 1 };
  const phone = n % 2 === 0 ? 2 : 1;
  const wide = FIGURE_GRID_WIDE_COLUMNS.find(c => n % c === 0) ?? FIGURE_GRID_WIDE_COLUMNS.find(c => n % c !== 1) ?? 5;
  return { phone, wide: Math.min(wide, n) };
}

const GRID_COLS: Readonly<Record<string, string>> = {
  '1/1': 'grid-cols-1 sm:grid-cols-1',
  '1/2': 'grid-cols-1 sm:grid-cols-2',
  '1/3': 'grid-cols-1 sm:grid-cols-3',
  '1/4': 'grid-cols-1 sm:grid-cols-4',
  '2/2': 'grid-cols-2 sm:grid-cols-2',
  '2/3': 'grid-cols-2 sm:grid-cols-3',
  '2/4': 'grid-cols-2 sm:grid-cols-4',
  '1/5': 'grid-cols-1 sm:grid-cols-5',
  '2/5': 'grid-cols-2 sm:grid-cols-5',
};

/** The one grid for figure tiles: takes the tiles in their reading order and decides the columns (see figureGridColumns). */
export function FigureGrid({ tiles }: { tiles: readonly ReactNode[] }) {
  const list = tiles.filter(t => t != null && t !== false);
  if (!list.length) return null;
  const { phone, wide } = figureGridColumns(list.length);
  return <div className={`mt-4 grid gap-3 ${GRID_COLS[`${phone}/${wide}`] ?? GRID_COLS['1/1']}`}>{list}</div>;
}

/**
 * Compat for BuildStatsPage until it migrates (another branch is changing it): its top/bottom rows become one FigureGrid
 * list, and its `topFour`/`bottomFour` column wishes no longer apply.
 */
export function FigureTiles({ top, bottom }: { top: ReactNode; bottom?: ReactNode; bottomFour?: boolean; topFour?: boolean }) {
  return <FigureGrid tiles={[...Children.toArray(top), ...Children.toArray(bottom)]} />;
}
