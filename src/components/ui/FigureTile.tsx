import { useState, type ReactNode } from 'react';
import Card from './Card';
import HintLabel from './HintLabel';
import LegendItem from './LegendItem';
import { FIGURE_CARD } from './figureCard';
import { ANALYTICS_COPY as C } from '../../../shared/analyticsReport';
import { monthDay } from '../../../shared/dateText';
import { FALLBACK_GREY } from '../../../shared/rules/colours';
import { sparklineFloorHeight } from '../../../shared/hourChartModel';
import { signedPercentText } from '../../../shared/numberText';
import { SPARK_BAR_OPACITY, SparkBar, SparkColumns, sparkRowWidth } from '../charts/SparkBar';
import HoverReadout from '../charts/HoverReadout';
import { ACTIVE_BG, FADED_OPACITY, useActivePart } from '../charts/useActivePart';
import { useElementWidth } from '../../hooks/useElementWidth';
import { CARD_NOTE } from '../../styles';
import { CARD_BAR_SHAPE } from '../Interval/TripTimeStrip';
import { SPARKLINE_CARD_HEIGHT } from '../Interval/HeadwaySparkline';

/**
 * The one internal figure tile (CIV-6118; CIV-5591's key figures and CIV-5530's daily counts, now one): its name (with its
 * hover hint), its figure, one short line, and optionally a bar per day in the route card's sparkline shape. The shared
 * card look is FIGURE_CARD (CIV-6071). CIV-6255 (Ryan: "each card has "Last 28 days" and also "Last 14 days" and another
 * "last 28 days" so it is confusing"): the section names the period once, under its heading; no tile names it.
 */

/** "+12%" against the period before, or "None before" when that one had none. The section's line says which periods. */
export function changeLine(now: number, before: number): string {
  return before > 0 ? signedPercentText((now - before) / before) : C.noEarlier;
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
  /** A part's figure, written at its busiest day while its legend entry is picked (CIV-6848). */
  partText?: (value: number) => string;
  /** The bars' full height in pixels; the route card's by default. A chart with its own height isn't the card's sparkline, so it fills its tile. */
  height?: number;
}

// CIV-5526 (Ryan: "Why do the sparklines look slightly different than in the route card"): the card's height, bar, gap and floor.
const H = SPARKLINE_CARD_HEIGHT;
/** CIV-6117: the least height of one part of a stacked bar: just enough to see, so a few million never looks like billions. */
const PART_FLOOR = 2;
/** The gap between a stacked bar's parts (its `gap-px`). */
const PART_GAP = 1;
/** A busiest day's figure: its rough width per character, and the space between it and its bar. */
const PEAK_CHAR_W = 8;
const PEAK_GAP = 2;
/** A figure longer than this (a source's name, not a count) is set smaller, so it fits its tile on one line. */
const LONG_FIGURE = 7;

/**
 * One key figure: its name, its figure (never wrapping; a figure cut at a narrow tile width has its full text on
 * hover, and `unit` sits smaller beside it on the same line), one short line under it, and optionally a sparkline. The
 * line always sits right under the figure, so every tile in a row reads the same way, with bars or without.
 */
export default function FigureTile({ name, value, unit, note, hint, sparkline }: {
  name: string;
  /** The figure. Left out, the tile is its name over its bars (CIV-6117: the total is a tile of its own). */
  value?: string;
  /** The figure's unit ("min"), shown smaller beside it on the same line. */
  unit?: string;
  /** One short line under the figure. */
  note?: string;
  /** What the figure counts, shown on hover, focus or tap of its name (HintLabel). */
  hint?: string;
  /** A bar per day under the line. */
  sparkline?: FigureSparkline;
}) {
  const days = sparkline?.days ?? [];
  const parts = sparkline?.parts;
  const height = sparkline?.height ?? H;
  const color = sparkline?.color ?? 'var(--color-brand)';
  // CIV-5976 (Ryan: "Why do these still look different than the route card sparklines"): the bars stand as close as the card's. They
  // used to spread over the tile, so the gaps grew with it (22px from bar to bar on a phone, 8 on the card). More days than fit share the tile.
  const rowWidth = sparkline?.height == null ? sparkRowWidth(days.length) : undefined;
  // The words over and under the bars end where the bars do, or a little further where they need the room.
  const wordsWidth = { className: rowWidth ? 'w-fit max-w-full' : '', style: { minWidth: rowWidth && `min(100%, ${rowWidth}px)` } };
  const top = Math.max(1, ...days.map(d => d.value));
  // CIV-6849: a stack's least heights and the gaps between its parts come out of the bar's height, so it never grows past the chart.
  const stackHeight = height - Math.max(0, ...days.map(d => (d.parts ?? []).filter(v => v > 0).length - 1)) * (PART_FLOOR + PART_GAP);
  // The legend picks a part, as every chart's does (VISUAL.md): the others fade in every bar.
  const { active, clear, faded, partEvents } = useActivePart();
  const [chartRef, chartWidth] = useElementWidth();
  const [hovered, setHovered] = useState<string | null>(null);
  const hoveredDay = days.find(d => d.date === hovered);
  const partHeight = (v: number) => (v > 0 ? Math.max(PART_FLOOR, (v / top) * stackHeight) : 0);
  // CIV-6848 (Ryan: "show the number beside the day that ai used the most"): the picked part's busiest day, its figure centred just
  // over that day's bar and no wider than its column, so it never reads as a neighbour's: where a column is too narrow for it (a
  // phone) it reads upwards. A day under the pointer has its own caption there, so the figure gives way to it.
  const activeIndex = parts?.findIndex(p => p.label === active) ?? -1;
  const peakValue = activeIndex < 0 ? 0 : Math.max(0, ...days.map(d => d.parts?.[activeIndex] ?? 0));
  const peakIndex = peakValue > 0 ? days.findIndex(d => d.parts?.[activeIndex] === peakValue) : -1;
  const peak = peakIndex >= 0 && !hoveredDay && sparkline?.partText && chartWidth > 0 ? (() => {
    const text = sparkline.partText(peakValue), column = chartWidth / days.length;
    const stack = (days[peakIndex].parts ?? []).reduce((h, v) => h + (v > 0 ? partHeight(v) + PART_GAP : 0), 0);
    return { text, center: (peakIndex + 0.5) * column, upwards: text.length * PEAK_CHAR_W > column, bottom: stack + PEAK_GAP };
  })() : null;
  // A narrow tile can cut a short figure too (a source name, or a count like "12,345" four across), so the full text is always on hover.
  const valueTitle = unit ? `${value} ${unit}` : value;
  return (
    <Card as="figure" tone="surface" padding="tight" className={`m-0 flex h-full flex-col ${FIGURE_CARD.frame}`}>
      <figcaption className={FIGURE_CARD.name}>{hint ? <HintLabel hint={hint}>{name}</HintLabel> : name}</figcaption>
      {value != null && (
        <p className={`m-0 flex items-baseline gap-x-1.5 ${value.length > LONG_FIGURE ? FIGURE_CARD.longValue : FIGURE_CARD.value}`}>
          <span className="min-w-0 truncate" title={valueTitle}>{value}</span>
          {unit && <span className={`shrink-0 ${FIGURE_CARD.unit}`}>{unit}</span>}
        </p>
      )}
      {note && <p title={note} className={`m-0 mt-1 truncate ${FIGURE_CARD.line}`}>{note}</p>}
      {sparkline && (
        <>
          {/* The route card's bar row (SparkColumns), a column per day (CIV-5976). The day under the pointer lights its column and is named
              above the bars, as an hour is on the card (CIV-6073); a day with none keeps a short grey mark, so the row reads as days. */}
          <div className="mt-auto pt-1">
            {/* CIV-6849, CIV-6852 (Ryan: "these also kinda overlap w the actual chart"; "i cant read these captions lol"): the
                caption has its own room above the bars and wraps, never cut. Every day's words, unseen, hold that room (the longest
                by letters isn't always the one that wraps), so the bars stay put while the pointer moves.
                The block sits at the tile's foot, so a tile whose words need two lines keeps its bars level with its row. */}
            <div className={`grid justify-items-end pb-1 text-right ${wordsWidth.className}`} style={wordsWidth.style} data-testid="tile-caption">
              {[...new Set(days.map(sparkline.dayText))].map(text => (
                <span key={text} aria-hidden="true" className="invisible col-start-1 row-start-1"><HoverReadout testId="tile-caption-room">{text}</HoverReadout></span>
              ))}
              {hoveredDay && <span className="col-start-1 row-start-1 self-end"><HoverReadout>{sparkline.dayText(hoveredDay)}</HoverReadout></span>}
            </div>
            <div ref={chartRef} className="relative" style={{ maxWidth: rowWidth }}>
            {peak && <span data-testid="part-peak" className={`${CARD_NOTE} pointer-events-none absolute -translate-x-1/2 whitespace-nowrap leading-none ${peak.upwards ? 'rotate-180 [writing-mode:vertical-rl]' : ''}`} style={{ left: peak.center, bottom: peak.bottom }}>{peak.text}</span>}
            <SparkColumns height={height} listLabel={name} onHover={k => setHovered(k as string | null)}
              columns={days.map(d => ({
                key: d.date,
                text: sparkline.dayText(d),
                hovered: hovered === d.date,
                bar: d.value <= 0 ? <SparkBar height={sparklineFloorHeight(height)} color={FALLBACK_GREY} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.dim} />
                  : parts && d.parts
                  ? <div className="flex w-full flex-col-reverse items-center gap-px">{d.parts.map((v, i) => v > 0 && parts[i] && (
                      <div key={parts[i].label} className="flex w-full justify-center transition-opacity" style={faded(parts[i].label) ? { opacity: FADED_OPACITY } : undefined}><SparkBar height={partHeight(v)} color={parts[i].color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} /></div>
                    ))}</div>
                  : <SparkBar height={Math.max(sparklineFloorHeight(height), (d.value / top) * height)} color={color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} />,
              }))} />
            </div>
          </div>
          {days.length > 1 && (
            <div className={`flex justify-between gap-x-2 mt-1 text-xs text-[var(--text-dim)] whitespace-nowrap ${wordsWidth.className}`} style={wordsWidth.style} aria-hidden="true">
              <span>{monthDay(days[0].date) ?? days[0].date}</span><span>{monthDay(days[days.length - 1].date) ?? days[days.length - 1].date}</span>
            </div>
          )}
          {parts && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              {parts.map(p => (
                <button key={p.label} type="button" {...partEvents(p.label)} onMouseLeave={clear} style={active === p.label ? { background: ACTIVE_BG } : undefined}
                  className="-mx-1.5 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-inherit focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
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
 * or wider widths (from md: below it four across leaves a tile too narrow for its figure). On a phone: two columns when the count is even, one (full-width tiles) when it is not. Wider: the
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
  '1/1': 'grid-cols-1 md:grid-cols-1',
  '1/2': 'grid-cols-1 md:grid-cols-2',
  '1/3': 'grid-cols-1 md:grid-cols-3',
  '1/4': 'grid-cols-1 md:grid-cols-4',
  '2/2': 'grid-cols-2 md:grid-cols-2',
  '2/3': 'grid-cols-2 md:grid-cols-3',
  '2/4': 'grid-cols-2 md:grid-cols-4',
  '1/5': 'grid-cols-1 md:grid-cols-5',
  '2/5': 'grid-cols-2 md:grid-cols-5',
};

/** The one grid for figure tiles: takes the tiles in their reading order and decides the columns (see figureGridColumns). */
export function FigureGrid({ tiles }: { tiles: readonly ReactNode[] }) {
  const list = tiles.filter(t => t != null && t !== false);
  if (!list.length) return null;
  const { phone, wide } = figureGridColumns(list.length);
  return <div className={`mt-4 grid gap-3 ${GRID_COLS[`${phone}/${wide}`] ?? GRID_COLS['1/1']}`}>{list}</div>;
}
