import { useId, useState } from 'react';
import { useElementWidth } from '../../hooks/useElementWidth';
import { SPARKLINE_HOUR_LABELS } from '../../../shared/config';
import { fadedNoteText } from '../../../shared/liveWording';
import { hourTime as clock } from '../../../shared/timeText';
import { liveChartHours } from '../../../shared/sparklinePeriods';
import DataTable from '../ui/DataTable';
import { minuteTicks, runTimeAxis } from '../../utils/chartAxis';
import { runTimeAmount } from '../../utils/headwayText';
import { countText } from '../../../shared/numberText';
import { SCHEDULED_COLUMN, STARTS_AT_COLUMN, TRIPS_COLUMN, USUALLY_COLUMN } from '../../../shared/noticeCopy';
import { CHART_LABEL } from './useActivePart';

export interface RunTimeHour {
  /** Hour of day the trips start, 0-23. */
  hour: number;
  n: number;
  scheduledMin: number;
  typicalMin: number;
}

const PAD_TOP_FULL = 22;
const PAD_BOTTOM_FULL = 22;
const AXIS_W_FULL = 40;
const LABEL_W_FULL = 118;

/** The minute range every chart in a row should share, with a little headroom, on whole 5-minute steps. */
export function runTimeScale(groups: ReadonlyArray<readonly RunTimeHour[]>): { min: number; max: number } {
  return runTimeAxis(groups.flat().flatMap(h => [h.scheduledMin, h.typicalMin]));
}

interface EndLabel { key: string; y: number; h: number; lines: string[]; color: string; weight: number }

/** Place labels near their line's end (`y` is the line's height there), top to bottom, at least their own height apart. */
function spread(labels: EndLabel[], min: number, max: number): Array<EndLabel & { top: number }> {
  const sorted = [...labels].sort((a, b) => a.y - b.y).map(l => ({ ...l, top: l.y - l.h / 2 }));
  for (let k = 1; k < sorted.length; k++) sorted[k].top = Math.max(sorted[k].top, sorted[k - 1].top + sorted[k - 1].h + 2);
  const overflow = sorted.length ? sorted[sorted.length - 1].top + sorted[sorted.length - 1].h - max : 0;
  if (overflow > 0) for (const l of sorted) l.top -= overflow;
  for (let k = 0; k < sorted.length; k++) sorted[k].top = Math.max(sorted[k].top, k ? sorted[k - 1].top + sorted[k - 1].h + 2 : min);
  return sorted;
}

/**
 * Run time against the schedule for one direction, by the hour trips start: the schedule as a dashed line, the usual
 * (median) run time as a solid line with dots. Each line is labelled where it ends; hours with few trips are faded. The whole chart is one focusable unit with a summary
 * label, each hour shows its figures on hover, and the same figures are available as a table.
 */
export default function RunTimeChart({ hours, scale, ariaLabel, minN = 5, height: H = 240, axis: axisProp, shade, caption = true, compact = false }: {
  hours: readonly RunTimeHour[];
  scale: { min: number; max: number };
  ariaLabel: string;
  minN?: number;
  /** Chart height in px. */
  height?: number;
  /** The hour axis (GTFS hours); charts side by side pass the same one. Default: liveChartHours for these hours. */
  axis?: readonly number[];
  /** Hours (0-23) to shade behind the lines: a chosen time of day drawn over the whole day. */
  shade?: (hour: number) => boolean;
  /** The line under the chart saying what the hours are and what faded dots mean (default yes). */
  caption?: boolean;
  /** A sparkline: the lines and dots over the hours, with no minute scale or end labels (hover still reads the figures). */
  compact?: boolean;
}) {
  const PAD_TOP = compact ? 6 : PAD_TOP_FULL, PAD_BOTTOM = compact ? 18 : PAD_BOTTOM_FULL, AXIS_W = compact ? 4 : AXIS_W_FULL, LABEL_W = compact ? 4 : LABEL_W_FULL;
  const tableId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useElementWidth();
  const axis = axisProp ?? liveChartHours(h => hours.some(x => x.hour === h && x.n >= minN));
  const slot = (h: number) => axis.findIndex(x => x % 24 === h);
  const pts = hours.map(h => ({ ...h, i: slot(h.hour) })).filter(h => h.i >= 0).sort((a, b) => a.i - b.i);
  const plotW = Math.max(0, width - AXIS_W - LABEL_W);
  const x = (i: number) => AXIS_W + (axis.length > 1 ? (i / (axis.length - 1)) * plotW : 0);
  const span = scale.max - scale.min || 1;
  const y = (m: number) => PAD_TOP + (1 - (m - scale.min) / span) * (H - PAD_TOP - PAD_BOTTOM);
  const ticks = minuteTicks(scale);
  // Runs of consecutive well-measured hours: lines break where an hour has no or few trips (those show as faded dots only).
  const runs: (typeof pts)[] = [];
  for (const p of pts.filter(q => q.n >= minN)) { const r = runs[runs.length - 1]; if (r && p.i === r[r.length - 1].i + 1) r.push(p); else runs.push([p]); }
  const path = (r: typeof pts, f: (p: (typeof pts)[number]) => number) => r.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(f(p))}`).join('');
  // Lines are labelled where they end, at the last hour with enough trips; labels are spread so they never overlap.
  const drawn = runs.filter(r => r.length > 1);
  const lastRun = drawn[drawn.length - 1];
  const last = lastRun ? lastRun[lastRun.length - 1] : pts[pts.length - 1];
  const ends = last ? spread([
    { key: 'usual', y: y(last.typicalMin), h: 15, lines: [USUALLY_COLUMN], color: 'var(--text-primary)', weight: 700 },
    { key: 'sched', y: y(last.scheduledMin), h: 15, lines: [SCHEDULED_COLUMN], color: 'var(--text-secondary)', weight: 400 },
  ], PAD_TOP - 8, H - PAD_BOTTOM) : [];
  const colW = plotW / Math.max(1, axis.length - 1);
  return (
    <figure className="m-0">
      <div ref={ref} role="img" aria-label={ariaLabel} aria-describedby={tableId} tabIndex={0} className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]">
        <div className="h-5 truncate text-xs text-[var(--text-secondary)]" aria-hidden="true">
          {hover != null && (() => { const p = pts.find(q => q.i === hover); return p ? <><span className="font-bold">{clock(p.hour)}</span> scheduled {runTimeAmount(p.scheduledMin)}, usually {Math.round(p.typicalMin)} ({countText(p.n)} trips{p.n < minN ? ', too few to rely on' : ''})</> : null; })()}
        </div>
        {width > 0 && pts.length > 0 && (
          <svg onPointerLeave={() => setHover(null)} width={width} height={H} aria-hidden="true" className="block overflow-visible">
            {shade && axis.map((h, i) => (shade(h % 24) ? <rect key={`shade${h}`} x={x(i) - colW / 2} y={PAD_TOP - 6} width={colW} height={H - PAD_TOP - PAD_BOTTOM + 6} rx={3} fill="var(--bg-btn-hover)" /> : null))}
            {hover != null && <rect x={x(hover) - colW / 2} y={PAD_TOP - 6} width={colW} height={H - PAD_TOP - PAD_BOTTOM + 6} rx={3} fill="var(--bg-btn-hover)" />}
            {!compact && ticks.map(t => (
              <g key={t}>
                <line x1={AXIS_W} x2={AXIS_W + plotW} y1={y(t)} y2={y(t)} stroke="var(--border-primary)" strokeWidth={1} opacity={0.7} />
                <text x={AXIS_W - 6} y={y(t) + 4} textAnchor="end" className={CHART_LABEL} fill="var(--text-dim)">{t}</text>
              </g>
            ))}
            {!compact && <text x={0} y={10} className={CHART_LABEL} fill="var(--text-dim)">min</text>}
            {runs.map((r, k) => r.length > 1 && <path key={`s${k}`} d={path(r, p => p.scheduledMin)} fill="none" stroke="var(--text-secondary)" strokeWidth={1.5} strokeDasharray="4 3" />)}
            {runs.map((r, k) => r.length > 1 && <path key={`u${k}`} d={path(r, p => p.typicalMin)} fill="none" stroke="var(--text-primary)" strokeWidth={2} strokeLinejoin="round" />)}
            {pts.map(p => <circle key={p.i} cx={x(p.i)} cy={y(p.typicalMin)} r={3.5} fill="var(--text-primary)" stroke="var(--bg-panel)" strokeWidth={1.5} opacity={p.n >= minN ? 1 : 0.35} />)}
            {!compact && last && ends.map(l => (
              <line key={`lead${l.key}`} x1={x(last.i) + 6} y1={l.y} x2={AXIS_W + plotW + 6} y2={l.top + 7} stroke="var(--text-dim)" strokeWidth={1} opacity={0.5} />
            ))}
            {!compact && ends.map(l => l.lines.map((t, k) => (
              <text key={`${l.key}${k}`} x={AXIS_W + plotW + 10} y={l.top + 11 + k * 14} className={CHART_LABEL} fontWeight={l.weight} fill={l.color}>{t}</text>
            )))}
            {axis.map((h, i) => SPARKLINE_HOUR_LABELS[h] && (
              <text key={h} x={x(i)} y={H - 4} textAnchor="middle" className={CHART_LABEL} fill="var(--text-dim)">{SPARKLINE_HOUR_LABELS[h]}</text>
            ))}
            {pts.map(p => (
              <rect key={`hit${p.i}`} x={x(p.i) - colW / 2} y={PAD_TOP} width={colW} height={H - PAD_TOP - PAD_BOTTOM} fill="transparent" onPointerEnter={() => setHover(p.i)} onPointerDown={() => setHover(p.i)} />
            ))}
          </svg>
        )}
        {width === 0 && <div style={{ height: H }} />}
      </div>
      {caption && <figcaption className="mt-1 text-xs text-[var(--text-dim)]">By the hour the trip starts. {fadedNoteText(minN, 'trips', 'dots')}</figcaption>}
      <div id={tableId} className="sr-only">
          <DataTable
            caption={ariaLabel}
            rows={pts}
            rowKey={p => p.hour}
            columns={[
              { key: 'hour', header: STARTS_AT_COLUMN, rowHeader: true, className: 'font-normal', cell: p => clock(p.hour) },
              { key: 'sched', header: SCHEDULED_COLUMN, cell: p => runTimeAmount(p.scheduledMin) },
              { key: 'usual', header: USUALLY_COLUMN, cell: p => runTimeAmount(p.typicalMin) },
              { key: 'n', header: TRIPS_COLUMN, cell: p => countText(p.n) },
            ]}
          />
      </div>
    </figure>
  );
}
