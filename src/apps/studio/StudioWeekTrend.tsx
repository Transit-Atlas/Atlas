import { FIGURE_HEAD_WRAP, FIGURE_MAIN, FIGURE_SCOPE_HEAD, FigureWithCompared, FiguresCard } from '../live/components/FiguresCard';
import DataTable from '../../components/ui/DataTable';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { LIVE_TREND_MAX_WEEKS } from '../../../shared/rules/live';
import { CARD_NOTICE } from '../../styles';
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
 * CIV-5237 (Editorial, CIV-4304): the first recorded day where the trend holds fewer weeks than Live keeps (LIVE_TREND_MAX_WEEKS),
 * so its earlier weeks are blank because nothing was recorded (TTC's non-followed routes start Nov 24, 2026); else null.
 */
export function trendRecordedSince(trend: readonly LiveTrendWeek[] | undefined): string | null {
  if (!trend?.length || trend.length >= LIVE_TREND_MAX_WEEKS) return null;
  const firsts = trend.map(w => w.dates[0]).filter(Boolean).sort();
  return firsts[0] ?? null;
}

/**
 * CIV-5237 (Ryan, "1": "a week-by-week trend"): Studio's Live route card lists every published week, newest first, with
 * its late share, bunching, typical gap beside the timetable's, and service delivered, for the time of day picked.
 */
export default function StudioWeekTrend({ v3, band }: { v3: LiveV3; band: DashboardBand }) {
  const rows = trendRows(v3.trend, band);
  if (rows.length < 2) return null;
  const share = (x: number | null | undefined) => (x == null ? MISSING_VALUE : percentText(x));
  const recordedSince = trendRecordedSince(v3.trend);
  return (
    <FiguresCard label={T.trendTitle}>
      {/* CIV-5888 (#1840; Ryan, CIV-4891: "dont wanna have to scroll sideways here too"): Studio's route card is about 200 px
          wide, so each week is a heading over its figures (the shared group row), the gap's timetable figure sits on a second
          line under its header's "scheduled", and the long headers wrap. */}
      <DataTable
        caption={T.trendTitle}
        rows={rows}
        rowKey={r => r.key}
        smallGaps
        rowGroupLabel={r => <span className={FIGURE_SCOPE_HEAD}>{r.week}</span>}
        columns={[
          { key: 'late', sortable: false, header: <span className={FIGURE_HEAD_WRAP}>{LATE_LABEL}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.late?.share) },
          { key: 'bunching', sortable: false, header: <span className={FIGURE_HEAD_WRAP}>{BUNCHING_LABEL}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.bunching?.share) },
          { key: 'gap', sortable: false, header: <span className={FIGURE_HEAD_WRAP}><FigureWithCompared main={T.gapColumn} compared={T.gapScheduledHead} /></span>, className: FIGURE_MAIN, cell: r => (r.f?.bunching?.typicalGapMin != null
            ? <FigureWithCompared main={T.gapCell(r.f.bunching.typicalGapMin)} compared={r.f.bunching.scheduledGapMin != null ? T.gapScheduled(r.f.bunching.scheduledGapMin) : undefined} />
            : MISSING_VALUE) },
          { key: 'delivered', sortable: false, header: <span className={FIGURE_HEAD_WRAP}>{SERVICE_DELIVERED_TITLE}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.delivered?.share) },
        ]}
      />
      {recordedSince ? <p className={CARD_NOTICE}>{T.recordedSince(recordedSince)}</p> : null}
    </FiguresCard>
  );
}
