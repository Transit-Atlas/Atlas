import { FigureNotes, FiguresCard } from '../live/components/FiguresCard';
import HourSpark, { type HourValue } from '../../components/charts/HourSpark';
import { countText } from '../../../shared/numberText';
import { NOT_SEEN_BY_HOUR_TEXT as T } from '../../../shared/liveWording';
import { weekForBand, type DashboardBand, type LiveV3 } from '../../../shared/liveDashboard';
import type { DeliveredHourDirection } from '../../../shared/routeMetrics';

type Cell = { seen: number; notSeen: number };
interface Row { hour: number; now: Cell | undefined; last: Cell | undefined }

/** The direction's cells by hour, for one week. */
function byHour(cells: readonly DeliveredHourDirection[] | undefined, dir: number): Map<number, Cell> {
  return new Map((cells ?? []).filter(c => c.directionId === dir).map(c => [c.hour, { seen: c.seen, notSeen: c.notSeen }]));
}

/** The table's rows: every hour with trips in either week, in clock order. Null when the file has no split (older files). */
export function notSeenByHourRows(v3: LiveV3, band: DashboardBand, dir: number): Row[] | null {
  const week = weekForBand(v3.weekly, band);
  const nowCells = week?.thisWeek.delivered?.byHourDirection;
  if (!week || !nowCells) return null;
  const now = byHour(nowCells, dir);
  const last = byHour(week.lastWeek.delivered?.byHourDirection, dir);
  return [...new Set([...now.keys(), ...last.keys()])].sort((a, b) => a - b).map(hour => ({ hour, now: now.get(hour), last: last.get(hour) }));
}

/**
 * CIV-5242: Studio's half of the unseen-trip split (the MCP's route_reliability gives the same cells): this week's and last
 * week's trips with no vehicle seen, by scheduled start hour, for the direction shown and the time of day picked.
 */
export default function StudioNotSeenByHour({ v3, band, dir }: { v3: LiveV3; band: DashboardBand; dir: number }) {
  const rows = notSeenByHourRows(v3, band, dir);
  if (!rows?.length) return null;
  // CIV-5472 (Ryan picked 1, "but only when there are trips missed"): with every trip seen, the one line says so and nothing more.
  // Ryan: "why is there a heading for a hidden chart", then "too" for the line: with every trip seen, the section is left out
  // (the week table's "service delivered 100%" already says so).
  if (rows.every(r => !r.now?.notSeen)) return null;
  // Otherwise one bar per hour, in the route card's hour-chart shape (HourSpark), "N of M" on hover.
  const values: HourValue[] = rows.filter(r => r.now).map(r => ({ hour: r.hour % 24, value: r.now!.notSeen, n: r.now!.seen + r.now!.notSeen }));
  const top = Math.max(1, ...values.map(v => v.value));
  return (
    <FiguresCard label={T.title}>
      <HourSpark values={values} hours={values.map(v => v.hour)} scale={{ min: 0, max: top }} color="var(--status-negative-text)" minN={0}
        format={n => countText(n)} unit={T.unit} valueHeader={T.title} hoverLine={(clock, v) => `${clock} ${T.cell(v.value, v.n)}`}
        ariaLabel={T.ariaLabel(values.reduce((n, v) => n + v.value, 0), values.reduce((n, v) => n + v.n, 0))} />
      <FigureNotes lines={[T.hourShort]} />
    </FiguresCard>
  );
}
