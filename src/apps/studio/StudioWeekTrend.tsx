import { FIGURE_HEAD, FIGURE_MAIN, FIGURE_ROW_LABEL, FIGURE_SCOPE_HEAD, FiguresCard } from '../live/components/FiguresCard';
import DataTable from '../../components/ui/DataTable';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { dateRange } from '../../../shared/dateText';
import { percentText } from '../../../shared/numberText';
import { BUNCHING_LABEL, LATE_LABEL, SERVICE_DELIVERED_TITLE, STUDIO_WEEK_EXTRA_TEXT as T } from '../../../shared/liveWording';
import type { DashboardBand, LiveTrendWeek, LiveV3, TrendFigures } from '../../../shared/liveDashboard';

interface Row { key: string; week: string; f: TrendFigures | undefined }

/** The trend's weeks with their figures for the time of day picked, newest first; weeks with no good day are left out. */
export function trendRows(trend: readonly LiveTrendWeek[] | undefined, band: DashboardBand): Row[] {
  return (trend ?? []).filter(w => w.healthyDates.length).map(w => ({ key: w.dates.at(-1)!, week: dateRange(w.dates[0], w.dates.at(-1)!), f: w.bands[band] }));
}

/**
 * CIV-5237 (Ryan, "1": "a week-by-week trend"): Studio's Live route card lists every published week, newest first, with
 * its late share, bunching, typical gap beside the timetable's, and service delivered, for the time of day picked.
 */
export default function StudioWeekTrend({ v3, band }: { v3: LiveV3; band: DashboardBand }) {
  const rows = trendRows(v3.trend, band);
  if (rows.length < 2) return null;
  const share = (x: number | null | undefined) => (x == null ? MISSING_VALUE : percentText(x));
  return (
    <FiguresCard label={T.trendTitle}>
      <DataTable
        caption={T.trendTitle}
        rows={rows}
        rowKey={r => r.key}
        columns={[
          { key: 'week', header: <span className={FIGURE_SCOPE_HEAD}>{T.weekColumn}</span>, rowHeader: true, className: FIGURE_ROW_LABEL, cell: r => r.week },
          { key: 'late', header: <span className={FIGURE_HEAD}>{LATE_LABEL}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.late?.share) },
          { key: 'bunching', header: <span className={FIGURE_HEAD}>{BUNCHING_LABEL}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.bunching?.share) },
          { key: 'gap', header: <span className={FIGURE_HEAD}>{T.gapColumn}</span>, className: FIGURE_MAIN, cell: r => (r.f?.bunching?.typicalGapMin != null ? T.gapCell(r.f.bunching.typicalGapMin, r.f.bunching.scheduledGapMin ?? null) : MISSING_VALUE) },
          { key: 'delivered', header: <span className={FIGURE_HEAD}>{SERVICE_DELIVERED_TITLE}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.delivered?.share) },
        ]}
      />
    </FiguresCard>
  );
}
