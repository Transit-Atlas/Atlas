import { FIGURE_HEAD, FIGURE_MAIN, FIGURE_ROW_LABEL, FIGURE_SCOPE_HEAD, FiguresCard } from '../live/components/FiguresCard';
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
  const gap = (f: TrendFigures | undefined) => (f?.bunching?.typicalGapMin != null ? T.gapCell(f.bunching.typicalGapMin, f.bunching.scheduledGapMin ?? null) : MISSING_VALUE);
  const recordedSince = trendRecordedSince(v3.trend);
  return (
    <FiguresCard label={T.trendTitle}>
      <DataTable
        caption={T.trendTitle}
        rows={rows}
        rowKey={r => r.key}
        smallGaps
        // CIV-5992 (Ryan's shot of the panel cut off on its left): five columns, one of them "10 min (scheduled 10 min)" on one
        // line, were wider than the panel, so it scrolled sideways. Bunching and the typical gap read as a line under their week.
        rowDetail={r => <span className="block -mt-1 text-[var(--text-muted)]">{BUNCHING_LABEL} {share(r.f?.bunching?.share)} · {T.gapColumn.toLowerCase()} {gap(r.f)}</span>}
        columns={[
          { key: 'week', sortable: false, header: <span className={FIGURE_SCOPE_HEAD}>{T.weekColumn}</span>, rowHeader: true, className: FIGURE_ROW_LABEL, cell: r => r.week },
          { key: 'late', sortable: false, header: <span className={FIGURE_HEAD}>{LATE_LABEL}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.late?.share) },
          { key: 'delivered', sortable: false, header: <span className={`${FIGURE_HEAD} !whitespace-normal`}>{SERVICE_DELIVERED_TITLE}</span>, className: FIGURE_MAIN, cell: r => share(r.f?.delivered?.share) },
        ]}
      />
      {recordedSince ? <p className={CARD_NOTICE}>{T.recordedSince(recordedSince)}</p> : null}
    </FiguresCard>
  );
}
