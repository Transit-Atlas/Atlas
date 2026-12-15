import { useState } from 'react';
import { countText } from '../../../shared/numberText';
import { monthDay } from '../../../shared/dateText';
import { SPARK_BAR_OPACITY, SparkBar, SparkColumns } from './SparkBar';
import { CARD_BAR_SHAPE } from '../Interval/TripTimeStrip';
import { SPARKLINE_HOURS } from '../../../shared/config';
import { SPARKLINE_CARD_HEIGHT } from '../Interval/HeadwaySparkline';
import { sparklineFloorHeight } from '../../../shared/hourChartModel';
import { CHART_LABEL } from './useActivePart';
import { CARD_NOTE } from '../../styles';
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

/**
 * CIV-5530 / CIV-5526 (Ryan: "what if we do a sparkline or two in here"): a small figure tile, its label, the total over the days
 * shown, the latest day's figure and a bar per day in the route card's sparkline shape (SPARK_BAR). The one tile for a daily count,
 * used two side by side (Questions, Calls) in the MCP link dialog and on the MCP analytics page.
 */
export default function SparkTile({ label, days, totalLabel, latestLabel, dayText, color = 'var(--accent)', valueText = countText, parts }: {
  label: string;
  days: readonly SparkDay[];
  /** "12 in 7 days": the total's words, given the total. */
  totalLabel: (total: number) => string;
  /** "3 today": the latest day's words, given its figure. */
  latestLabel: (latest: number) => string;
  /** A bar's hover and screen-reader words ("Dec 13: 3"). */
  dayText: (day: SparkDay) => string;
  /** CSS colour (a token). */
  color?: string;
  /** How the total is written (CIV-5968: hours; CIV-5971: compact tokens). */
  valueText?: (n: number) => string;
  /**
   * CIV-5971: stacks each day's bar by these parts, with a legend under the dates. A part with any count keeps the sparkline's
   * floor height, so a small one still shows beside a large one.
   */
  parts?: readonly SparkPart[];
}) {
  const total = days.reduce((n, d) => n + d.value, 0);
  const latest = days.length ? days[days.length - 1].value : 0;
  const top = Math.max(1, ...days.map(d => d.value));
  const [hovered, setHovered] = useState<string | null>(null);
  // At least the card's 24 hour slots, so a day is never wider than a card hour.
  const slots = Math.max(days.length, SPARKLINE_HOURS.length);
  return (
    <figure className="m-0 min-w-0 rounded-lg border border-[var(--border-primary)] px-3 py-2">
      <figcaption className={`${CHART_LABEL} text-[var(--text-muted)]`}>{label}</figcaption>
      <p className="m-0 mt-0.5 text-lg font-black leading-tight text-[var(--text-primary)]">{valueText(total)}</p>
      <p className={`m-0 ${CARD_NOTE}`}>{totalLabel(total)} · {latestLabel(latest)}</p>
      {/* CIV-5976: the route card sparkline's own bar row (SparkColumns): one card hour's width per day, so the days sit at the
          card's spacing, ending at the right edge; a day with none is blank; the hovered day lights its column; dates under the
          first and last day. */}
      <SparkColumns className="mt-1.5" height={H} slots={slots} listLabel={label} onHover={k => setHovered(k as string | null)}
        columns={days.map(d => ({
          key: d.date,
          title: dayText(d),
          text: dayText(d),
          hovered: hovered === d.date && d.value > 0,
          bar: d.value <= 0 ? undefined : parts && d.parts
            ? <div className="flex flex-col-reverse items-center gap-px">{d.parts.map((v, i) => v > 0 && parts[i] && (
                <SparkBar key={parts[i].label} height={Math.max(sparklineFloorHeight(H), (v / top) * H)} color={parts[i].color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} />
              ))}</div>
            : <SparkBar height={Math.max(sparklineFloorHeight(H), (d.value / top) * H)} color={color} shape={CARD_BAR_SHAPE} opacity={SPARK_BAR_OPACITY.active} hovered={hovered === d.date} />,
        }))} />
      {days.length > 1 && (
        <div className="flex justify-between mt-1 text-xs text-[var(--text-dim)] whitespace-nowrap" style={{ marginLeft: `${((slots - days.length) / slots) * 100}%` }} aria-hidden="true">
          <span>{monthDay(days[0].date) ?? days[0].date}</span><span>{monthDay(days[days.length - 1].date) ?? days[days.length - 1].date}</span>
        </div>
      )}
      {parts && (
        <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-xs text-[var(--text-muted)]">
          {parts.map(p => <li key={p.label}><LegendItem color={p.color}>{p.label}</LegendItem></li>)}
        </ul>
      )}
    </figure>
  );
}
