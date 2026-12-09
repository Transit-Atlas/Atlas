import { useMemo, type MouseEvent, type ReactNode } from 'react';
import { rankStops, type DashboardBandData, type LiveV3, type UncertainStart } from '../../../../../shared/liveDashboard';
import { DELAY_LEGEND_TITLE, DIRECTION_LABEL, LATE_LABEL, lateStopsIntro, stopsRankedLateText } from '../../../../../shared/liveWording';
import { liveStopName } from '../../../../../shared/stopLabel';
import ErrorBoundary from '../../../../components/ErrorBoundary';
import ArrowLink from '../../../../components/ui/ArrowLink';
import { SectionTitle } from '../../../../components/ui/PageTitle';
import SortableDataTable from '../../../../components/ui/SortableDataTable';
import { PAGE_FIGURE_COLUMN_REM } from '../../../../components/ui/DataTable';
import { PageTable } from '../../../../components/ui/PageSection';
import Section from './Section';
import { mins } from './figures';
import { lateShareColor } from '../lateShare';
import LegendItem from '../../../../components/ui/LegendItem';
import { LIVE_NO_STOP_TO_RANK, DEPARTURES_COLUMN, STOPS_MOST_OFTEN_LATE_LABEL, STOP_COLUMN, LIVE_LATE_STOPS_CAPTION, liveLateStopsTopCaption } from '../../../../../shared/noticeCopy';
import LateStopsMap from '../LateStopsMapLazy';
import { LATE_MAP_HINT, lateStopSpots } from '../lateStopsMapModel';
import { countOf } from '../../../../../shared/overflowText';
import { percentText, countText } from '../../../../../shared/numberText';
import { routeShortLabel } from '../../../../../shared/format';

/** The one derivation of the worst-stops list (the stops ranked by share of late departures), so every surface lists the same stops. */
export function worstStopsModel(v3: LiveV3, data: DashboardBandData, dir: number | null, uncertain: readonly UncertainStart[], limit: number) {
  const top = rankStops(data.stops, dir, uncertain).slice(0, limit);
  const hidden = uncertain.filter(u => dir == null || u.directionId === dir);
  return { top, hidden, both: dir == null, directionLabels: v3.directionLabels };
}

const EMPTY = LIVE_NO_STOP_TO_RANK;
/** A figure column's width, the data pages' one (rem). */
const FIGURE = PAGE_FIGURE_COLUMN_REM;

/** The tool panel's short clickable list, built from the same model: a stop name and its late share. */
export function worstStopRows(v3: LiveV3, data: DashboardBandData, dir: number | null, uncertain: readonly UncertainStart[], limit: number, onPick: (stopId: string) => void) {
  return worstStopsModel(v3, data, dir, uncertain, limit).top.map(x => ({ key: x.stopId, label: liveStopName(x.name), value: percentText(x.lateShare), onPick: () => onPick(x.stopId) }));
}

/**
 * The stops most often late. `columns` 'compact' is the dashboard's three columns; 'full' adds the late-share bar, the
 * typical delay and the departure count. With `id` the list is a titled Section (`shrink`,
 * `boundary` as on Section); without it, it is the dashboard's own card, a section of its own with `footerLink`.
 * `intro` adds the thresholds line; `notRanked` the note about stops whose delay is less exact; `onPick`/`canPick`
 * turn stop names into buttons that choose the stop.
 */
export default function WorstStopsSection({ v3, data, dir, uncertain, limit, columns, title, id, shrink, boundary, intro = false, notRanked = false, onPick, canPick, footerLink, map }: {
  v3: LiveV3; data: DashboardBandData; dir: number | null; uncertain: readonly UncertainStart[]; limit: number;
  columns: 'compact' | 'full'; title: string; id?: string; shrink?: boolean; boundary?: string;
  intro?: boolean; notRanked?: boolean;
  onPick?: (directionId: number, stopId: string) => void; canPick?: (directionId: number, stopId: string) => boolean;
  footerLink?: { text: string; href: string; onClick: () => void };
  /** CIV-1405: the list shown as a map of the route instead of a table; each stop's card holds its figures. */
  map?: { agency: string; route: string };
}): ReactNode {
  const { top, hidden, both, directionLabels } = useMemo(() => worstStopsModel(v3, data, dir, uncertain, limit), [v3, data, dir, uncertain, limit]);
  const dirText = (d: number) => directionLabels[String(d)];
  const full = columns === 'full';
  // The share, with the strip's three late colours as a dot (the Full analysis: no bar repeating the number).
  const bar = (share: number) => <LegendItem color={lateShareColor(share)} className="gap-2">{percentText(share)}</LegendItem>;
  const table = top.length ? (
    <PageTable>
      <SortableDataTable
        narrowFit
        rowTitle={s => `${s.name}: ${countText(s.n)} departures`}
        caption={full ? LIVE_LATE_STOPS_CAPTION : liveLateStopsTopCaption(limit)}
        defaultSort="late"
        rows={top}
        rowKey={s => `${s.stopId}-${s.directionId}`}
        columns={[
          onPick && canPick
            ? { key: 'stop', header: STOP_COLUMN, rowHeader: true, className: 'font-normal', cell: s => !canPick(s.directionId, s.stopId) ? s.name : <button type="button" onClick={() => onPick(s.directionId, s.stopId)} className="text-left font-[inherit] hover:underline max-sm:min-h-[44px] max-sm:w-full">{s.name}</button> }
            : { key: 'stop', header: STOP_COLUMN, rowHeader: true, className: 'font-normal break-words', cell: s => <span title={s.name}>{s.name}</span> },
          ...(both ? [{ key: 'dir', header: DIRECTION_LABEL, align: 'left' as const, cell: (s: (typeof top)[number]) => directionLabels[String(s.directionId)] }] : []),
          full
            ? { key: 'late', header: LATE_LABEL, width: FIGURE, worst: (s: (typeof top)[number]) => s.lateShare, cell: (s: (typeof top)[number]) => bar(s.lateShare) }
            : { key: 'late', header: LATE_LABEL, width: FIGURE, worst: (s: (typeof top)[number]) => s.lateShare, cell: (s: (typeof top)[number]) => <span title={`${countText(s.n)} departures`}>{percentText(s.lateShare)}</span> },
          ...(full ? [
            { key: 'median', header: DELAY_LEGEND_TITLE, width: FIGURE, worst: (s: (typeof top)[number]) => s.medianMin, cell: (s: (typeof top)[number]) => mins(s.medianMin) },
            { key: 'n', header: DEPARTURES_COLUMN, narrowHide: true, width: FIGURE, cell: (s: (typeof top)[number]) => countText(s.n) },
          ] : []),
        ]}
      />
    </PageTable>
  ) : <p className="mt-3 text-sm text-[var(--text-muted)]">{EMPTY}</p>;
  const mapped = map && top.length ? (() => {
    const spots = lateStopSpots(top.map(s => ({ key: `${s.stopId}-${s.directionId}`, lonLat: s.lonLat ?? null, name: s.name, line: `${both ? `${dirText(s.directionId)}: ` : ''}${percentText(s.lateShare)} late`, lateShare: s.lateShare })));
    return <LateStopsMap spots={spots} routes={map} label={`Map of ${routeShortLabel(map.route)} and its ${countOf(top.length, 'stop')} most often late`} className="mt-6" />;
  })() : null;
  const introLine = intro && <p className="mt-2 text-sm text-[var(--text-muted)]">{map
    ? `${lateStopsIntro(top.length, { scope: 'route', window: v3.thresholds })} ${LATE_MAP_HINT}`
    : stopsRankedLateText(v3.thresholds)}</p>;
  const note = notRanked && hidden.length > 0 && (
    <p className="mt-2 max-w-2xl text-xs text-[var(--text-dim)]">
      The first {countOf(hidden[0].stops, 'stop')} {hidden.length === 1 ? directionLabels[String(hidden[0].directionId)].toLowerCase() : 'in some directions'} aren’t ranked, since delay is less exact there (see the note above).
    </p>
  );
  if (id) return <Section id={id} title={title} shrink={shrink} boundary={boundary}>{introLine}{mapped ?? table}{note}</Section>;
  return (
    <section className="mt-12 max-w-xl" aria-label={STOPS_MOST_OFTEN_LATE_LABEL}>
      <ErrorBoundary label={boundary ?? ''}>
        <div className="min-w-0">
          <SectionTitle>{title}</SectionTitle>
          {table}
          {footerLink && <p className="mt-3"><ArrowLink href={footerLink.href} onClick={(e: MouseEvent) => { e.preventDefault(); footerLink.onClick(); }}>{footerLink.text}</ArrowLink></p>}
        </div>
      </ErrorBoundary>
    </section>
  );
}
