import type { ReactNode } from 'react';
import { LIVE_MIN_SAMPLE } from '../../../../../shared/rules/live';
import { type DashboardBand, type LiveV3 } from '../../../../../shared/liveDashboard';
import { DIRECTION_LABEL, EXTRA_WAIT_LABEL, fadedNoteText } from '../../../../../shared/liveWording';
import { isMajorStop, shortStopName } from '../../../../../shared/stopLabel';
import ProfileBars, { sharedScale, type ProfilePoint } from '../../../../components/charts/ProfileBars';
import SortableDataTable from '../../../../components/ui/SortableDataTable';
import { PageTable } from '../../../../components/ui/PageSection';
import Section from './Section';
import { headwayExactAmount } from '../../../../utils/headwayText';
import { dirsOf, mins } from './figures';
import { LIVE_EXTRA_WAIT_INTRO, LIVE_NO_FREQUENT_STOP, GAPS_COLUMN, SCHEDULED_EVERY_COLUMN, STOP_COLUMN, LIVE_EXTRA_WAIT_CHART_CAPTION, EXTRA_MINUTES_AXIS, LIVE_EXTRA_WAIT_STOPS_CAPTION } from '../../../../../shared/noticeCopy';
import { countText } from '../../../../../shared/numberText';
import { SubsectionTitle } from '../../../../components/ui/PageTitle';

/** The one derivation of the extra-wait figures, so every surface draws the same numbers. */
export function extraWaitModel(v3: LiveV3, band: DashboardBand, dir: number | null) {
  const all = v3.extraWait?.[band];
  if (!all) return null;
  const dirs = dirsOf(v3, dir);
  const pointsOf = (d: number): ProfilePoint[] => all.filter(s => s.directionId === d).map(s => ({ label: s.name, short: shortStopName(s.name), major: isMajorStop(s.name), y: Math.max(0, s.extraWaitMin), n: s.gaps }));
  const scale = sharedScale(dirs.map(pointsOf));
  const worst = all.filter(s => (dir == null || s.directionId === dir) && s.gaps >= LIVE_MIN_SAMPLE).sort((a, b) => b.extraWaitMin - a.extraWaitMin).slice(0, 10);
  return { all, dirs, pointsOf, scale, worst };
}

const EMPTY = LIVE_NO_FREQUENT_STOP;

/**
 * Extra wait: how much longer riders wait than scheduled, at stops with service every 15 minutes or better.
 * `full` is the Full analysis section (intro, a sentence per direction); `compact` is the Explore section, which
 * keeps its own section id, narrows inside its grid and guards the content with `boundary`.
 */
export default function ExtraWaitSection({ v3, band, dir, detail, boundary }: { v3: LiveV3; band: DashboardBand; dir: number | null; detail: 'full' | 'compact'; boundary?: string }): ReactNode {
  const full = detail === 'full';
  const m = extraWaitModel(v3, band, dir);
  if (!m && full) return null;
  const frame = (children: ReactNode) => <Section id={full ? 'wait' : 'x-wait'} title={EXTRA_WAIT_LABEL} shrink={!full} boundary={boundary}>{children}</Section>;
  if (!m) return frame(null);
  const { all, dirs, pointsOf, scale } = m;
  // The Full analysis lists the five longest waits (the rest are in the chart's hover text); Explore lists ten.
  const worst = full ? m.worst.slice(0, 5) : m.worst;
  const points0 = Math.max(0, ...dirs.map(d => pointsOf(d).length));
  if (all.length === 0) {
    return frame(<>
      {full && <p className="mt-2 text-sm text-[var(--text-muted)]">{LIVE_EXTRA_WAIT_INTRO}</p>}
      <p className="mt-3 text-sm text-[var(--text-muted)]">{EMPTY}</p>
    </>);
  }
  return frame(<>
    {full && <p className="mt-2 text-sm text-[var(--text-muted)]">{LIVE_EXTRA_WAIT_INTRO}</p>}
    <div className={`mt-4 grid ${full ? 'gap-6' : 'gap-x-10 gap-y-8'} ${dirs.length > 1 ? 'lg:grid-cols-2' : ''}`}>
      {dirs.map(d => {
        const label = v3.directionLabels[String(d)];
        const points = pointsOf(d);
        return (
          <div key={d} className="min-w-0">
            <SubsectionTitle>{label}</SubsectionTitle>
            {points.length > 1 && (
              <ProfileBars
                ariaLabel={`${label}: extra wait at each stop along the route.`}
                points={points}
                formatY={mins}
                unit="gaps"
                valueHeader={EXTRA_WAIT_LABEL}
                caption={full ? undefined : LIVE_EXTRA_WAIT_CHART_CAPTION}
                fadedNote={!full}
                peakLabel={full}
                axisTitle={EXTRA_MINUTES_AXIS}
                scale={scale}
              />
            )}
          </div>
        );
      })}
    </div>
    {full && points0 > 1 && <p className="mt-2 text-xs text-[var(--text-dim)]">{fadedNoteText(30, 'gaps')}</p>}
    {worst.length > 0 && (
      <PageTable>
        <SortableDataTable
          narrowFit
          rowTitle={s => `${s.name}: ${countText(s.gaps)} gaps`}
          caption={LIVE_EXTRA_WAIT_STOPS_CAPTION}
          defaultSort="extra"
          rows={worst}
          rowKey={s => `${s.stopId}-${s.directionId}`}
          columns={[
            { key: 'stop', header: STOP_COLUMN, rowHeader: true, className: full ? 'font-normal break-words' : 'font-normal', cell: s => (full ? <span title={s.name}>{s.name}</span> : s.name) },
            ...(dir == null ? [{ key: 'dir', header: DIRECTION_LABEL, align: 'left' as const, cell: (s: (typeof worst)[number]) => v3.directionLabels[String(s.directionId)] }] : []),
            { key: 'extra', header: EXTRA_WAIT_LABEL, worst: s => s.extraWaitMin, cell: s => mins(s.extraWaitMin) },
            { key: 'sched', header: SCHEDULED_EVERY_COLUMN, narrowHide: true, cell: s => headwayExactAmount(s.scheduledGapMin) },
            { key: 'n', header: GAPS_COLUMN, narrowHide: true, cell: s => countText(s.gaps) },
          ]}
        />
      </PageTable>
    )}
  </>);
}
