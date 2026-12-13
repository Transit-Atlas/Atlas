import { FIGURE_HEAD, FIGURE_MAIN, FIGURE_OTHER, FIGURE_ROW_LABEL, FIGURE_SCOPE_HEAD, FigureNotes, FiguresCard } from '../live/components/FiguresCard';
import DataTable from '../../components/ui/DataTable';
import { HOUR_COLUMN, LAST_WEEK_COLUMN, THIS_WEEK_COLUMN } from '../../../shared/noticeCopy';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { hourTime } from '../../../shared/timeText';
import { NOT_SEEN_BY_HOUR_TEXT as T } from '../../../shared/liveWording';
import { TRIP_STOP_STATUS_LABELS } from '../../../shared/segmentTripStatus';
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
  const value = (c: Cell | undefined) => (c ? T.cell(c.notSeen, c.seen + c.notSeen) : MISSING_VALUE);
  const none = rows.every(r => !r.now?.notSeen);
  return (
    <FiguresCard label={T.title}>
      <DataTable
        caption={T.title}
        rows={rows}
        rowKey={r => String(r.hour)}
        columns={[
          { key: 'hour', header: <span className={FIGURE_SCOPE_HEAD}>{HOUR_COLUMN}</span>, rowHeader: true, className: FIGURE_ROW_LABEL, cell: r => hourTime(r.hour) },
          { key: 'now', header: <span className={FIGURE_HEAD}>{THIS_WEEK_COLUMN}</span>, className: FIGURE_MAIN, cell: r => value(r.now) },
          { key: 'last', header: <span className={FIGURE_HEAD}>{LAST_WEEK_COLUMN}</span>, className: FIGURE_OTHER, cell: r => value(r.last) },
        ]}
      />
      <FigureNotes lines={[TRIP_STOP_STATUS_LABELS.not_seen, T.hourNote, ...(none ? [T.noneNote] : [])]} />
    </FiguresCard>
  );
}
