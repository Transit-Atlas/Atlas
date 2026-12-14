import { countText } from '../../../shared/numberText';
import { SPARK_BAR } from './sparkParts';
import { CHART_LABEL } from './useActivePart';
import { CARD_NOTE } from '../../styles';

export interface SparkDay {
  /** The day, YYYY-MM-DD; named in the bar's hover text. */
  date: string;
  value: number;
}

const H = 28;

/**
 * CIV-5530 / CIV-5526 (Ryan: "what if we do a sparkline or two in here"): a small figure tile, its label, the total over the days
 * shown, the latest day's figure and a bar per day in the route card's sparkline shape (SPARK_BAR). The one tile for a daily count,
 * used two side by side (Questions, Calls) in the MCP link dialog and on the MCP analytics page.
 */
export default function SparkTile({ label, days, totalLabel, latestLabel, dayText, color = 'var(--accent)' }: {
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
}) {
  const total = days.reduce((n, d) => n + d.value, 0);
  const latest = days.length ? days[days.length - 1].value : 0;
  const top = Math.max(1, ...days.map(d => d.value));
  return (
    <figure className="m-0 min-w-0 rounded-lg border border-[var(--border-primary)] px-3 py-2">
      <figcaption className={`${CHART_LABEL} text-[var(--text-muted)]`}>{label}</figcaption>
      <p className="m-0 mt-0.5 text-lg font-black leading-tight text-[var(--text-primary)]">{countText(total)}</p>
      <p className={`m-0 ${CARD_NOTE}`}>{totalLabel(total)} · {latestLabel(latest)}</p>
      <ul className="m-0 mt-1.5 flex list-none p-0" style={{ height: H }} aria-label={label}>
        {days.map(d => (
          <li key={d.date} className="relative flex-1" title={dayText(d)}>
            <span className="sr-only">{dayText(d)}</span>
            <span aria-hidden="true" className={SPARK_BAR} style={{ bottom: 0, height: d.value ? Math.max(2, (d.value / top) * H) : 1, background: d.value ? color : 'var(--border-primary)' }} />
          </li>
        ))}
      </ul>
    </figure>
  );
}
