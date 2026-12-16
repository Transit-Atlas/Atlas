import { useState } from 'react';
import { countText } from '../../../shared/numberText';
import { monthDay } from '../../../shared/dateText';
import { SPARK_BAR_OPACITY, SparkBar, SparkColumns } from './SparkBar';
import { CARD_BAR_SHAPE } from '../Interval/TripTimeStrip';
import { FALLBACK_GREY } from '../../../shared/rules/colours';
import { SPARKLINE_CARD_HEIGHT } from '../Interval/HeadwaySparkline';
import { sparklineFloorHeight } from '../../../shared/hourChartModel';
import Card from '../ui/Card';
import HintLabel from '../ui/HintLabel';
import { FIGURE_CARD } from '../ui/figureCard';
import HoverReadout from './HoverReadout';
import { ACTIVE_BG, FADED_OPACITY, useActivePart } from './useActivePart';
import LegendItem from '../ui/LegendItem';

export interface SparkDay {
  /** The day, YYYY-MM-DD; named in the bar's hover text. */
  date: string;
  value: number;
  /** CIV-5971: the day's bar stacked in parts (summing to `value`), bottom first; each part's colour from `parts` on the tile. */
  parts?: readonly number[];
}

/** CIV-5971: a stacked tile's parts, in stacking order (bottom first): legend words and colour. */
export interface SparkPart { label: string; color: string }

// CIV-5526 (Ryan: "Why do the sparklines look slightly different than in the route card"): the card's height, bar, gap and floor.
const H = SPARKLINE_CARD_HEIGHT;
/** CIV-6117: the least height of one part of a stacked bar: just enough to see, so a few million never looks like billions. */
const PART_FLOOR = 2;

/**
 * CIV-5530 / CIV-5526 (Ryan: "what if we do a sparkline or two in here"): a small figure tile, its label, the total over the days
 * shown, the latest day's figure and a bar per day in the route card's sparkline shape (SPARK_BAR). The one tile for a daily count,
 * used two side by side (Questions, Calls) in the MCP link dialog and on the MCP analytics page.
 */
export default function SparkTile({ label, days, totalLabel, latestLabel, dayText, color = 'var(--color-brand)', valueText = countText, parts, hint, chartOnly = false }: {
  label: string;
  days: readonly SparkDay[];
  /** "12 in 7 days": the total's words, given the total. */
  totalLabel?: (total: number) => string;
  /** "3 today": the latest day's words, given its figure. */
  latestLabel?: (latest: number) => string;
  /** A bar's hover and screen-reader words ("Dec 13: 3"). */
  dayText: (day: SparkDay) => string;
  /** CSS colour (a token). */
  color?: string;
  /** How the total is written (CIV-5968: hours; CIV-5971: compact tokens). */
  valueText?: (n: number) => string;
  /**
   * CIV-5971: stacks each day's bar by these parts, with a legend under the dates. A part with any count keeps a thin
   * line (PART_FLOOR), so a small one still shows beside a large one.
   */
  parts?: readonly SparkPart[];
  /** What the figure counts, shown on hover, focus or tap of its name (HintLabel). */
  hint?: string;
  /** CIV-6117: the name over the bars, with no total (the total is a tile of its own). */
  chartOnly?: boolean;
}) {
  const total = days.reduce((n, d) => n + d.value, 0);
  const latest = days.length ? days[days.length - 1].value : 0;
  const top = Math.max(1, ...days.map(d => d.value));
  // The legend picks a part, as every chart's does (VISUAL.md): the others fade in every bar.
  const { active, clear, faded, partEvents } = useActivePart();
  const [hovered, setHovered] = useState<string | null>(null);
  const hoveredDay = days.find(d => d.date === hovered);
  const lines = [totalLabel?.(total), latestLabel?.(latest)].filter(Boolean).join(' · ');
  return (
    <Card as="figure" tone="surface" padding="tight" className={`m-0 ${FIGURE_CARD.frame}`}>
      <figcaption className={FIGURE_CARD.name}>{hint ? <HintLabel hint={hint}>{label}</HintLabel> : label}</figcaption>
      {!chartOnly && <p className={`m-0 ${FIGURE_CARD.value}`}>{valueText(total)}</p>}
      {lines && <p className={`m-0 ${FIGURE_CARD.line}`}>{lines}</p>}
      {/* The route card's bar row (SparkColumns), a column per day across the whole card (CIV-5976; Ryan: "so they look less
          empty"). The day under the pointer lights its column and is named above the bars, as an hour is on the card (CIV-6073);
          a day with none keeps a short grey mark, so the row reads as days. */}
      <div className="relative mt-1 pt-5">
      {hoveredDay && <HoverReadout className="absolute right-0 top-0 max-w-full truncate">{dayText(hoveredDay)}</HoverReadout>}
      <SparkColumns height={H} listLabel={label} onHover={k => setHovered(k as string | null)}
        columns={days.map(d => ({
          key: d.date,
          text: dayText(d),
          hovered: hovered === d.date,
          bar: d.value <= 0 ? <SparkBar height={sparklineFloorHeight(H)} color={FALLBACK_GREY} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.dim} />
            : parts && d.parts
            ? <div className="flex w-full flex-col-reverse items-center gap-px">{d.parts.map((v, i) => v > 0 && parts[i] && (
                <div key={parts[i].label} className="flex w-full justify-center transition-opacity" style={faded(parts[i].label) ? { opacity: FADED_OPACITY } : undefined}><SparkBar height={Math.max(PART_FLOOR, (v / top) * H)} color={parts[i].color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} /></div>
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
    </Card>
  );
}
