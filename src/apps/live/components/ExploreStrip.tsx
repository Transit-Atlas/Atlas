import { useMemo, type ReactNode } from 'react';
import {
  LINK_LABELS, linkValueText, liveBandData,
  type DashboardBand, type DashboardBandData, type LiveV3, type UncertainStart,
} from '../../../../shared/liveDashboard';
import { scheduledEveryText } from '../../../../shared/headwayText';
import { minutesText } from '../../../../shared/liveFormat';
import { stretchLabel } from '../../../../shared/stopLabel';
import Card from '../../../components/ui/Card';
import { SubsectionTitle } from '../../../components/ui/PageTitle';
import type { RouteStripMode } from './RouteStrip';
import DirectionStrip, { directionStopsById } from './DirectionStrip';
import { delayText, type RouteStripStop } from './routeStripModel';
import { dirsOf, mins } from './sections/figures';
import { DELAY_LEGEND_TITLE, EXTRA_WAIT_LABEL, GAPS_OFF_SCHEDULE_LABEL, GROWS_LABEL, LATE_LABEL, LINKED_LABEL, LINKED_TO_TITLE, NOT_LINKED_LABEL, NOT_MEASURED_LABEL, NOT_MEASURED_VALUE, TOO_CLOSE_LABEL, TOO_FAR_LABEL, TYPICAL_ADDED } from '../../../../shared/liveWording';
import { LIVE_LESS_EXACT_HERE, LIVE_NOTHING_LINKED } from '../../../../shared/noticeCopy';
import { percentText, countText } from '../../../../shared/numberText';

/** What is open in the detail panel: a stop (by its place in the direction's strip) or a marked stretch. */
export type Selection = { dir: number; kind: 'stop'; stopId: string } | { dir: number; kind: 'stretch'; mode: RouteStripMode };

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border-primary)] py-2 last:border-b-0">
      <dt className="text-sm text-[var(--text-muted)]">{label}</dt>
      <dd className="m-0 text-right">
        <span className="text-base font-black tracking-tight">{value}</span>
        {sub && <span className="block text-xs text-[var(--text-dim)]">{sub}</span>}
      </dd>
    </div>
  );
}

function Block({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="mt-4 first:mt-0">
      {title && <h4 className="text-sm font-black">{title}</h4>}
      <dl className="m-0">{children}</dl>
    </div>
  );
}

/** Everything known about the picked stop or stretch, for the time of day chosen above. */
function DetailPanel({ v3, band, sel, stops, data }: { v3: LiveV3; band: DashboardBand; sel: Selection; stops: Map<string, RouteStripStop>; data: DashboardBandData }) {
  const strip = { label: v3.directionLabels[String(sel.dir)] };
  const buildup = data.buildup.find(b => b.directionId === sel.dir);
  const bunchBand = v3.bunching.find(b => b.directionId === sel.dir)?.bands[band];

  if (sel.kind === 'stretch') {
    if (sel.mode === 'delay') {
      const f = buildup?.forms;
      if (!f) return null;
      return (
        <Panel title={stretchLabel(f.fromName, f.toName)} sub={strip.label}>
          <Block>
            <Fact label={TYPICAL_ADDED} value={mins(f.medianAddedMin)} />
            <Fact label={GROWS_LABEL} value={percentText(f.growShare)} sub={`of ${countText(f.n)}`} />
            <Fact label={DELAY_LEGEND_TITLE} value={mins(f.medianDelayMin)} />
          </Block>
        </Panel>
      );
    }
    const b = bunchBand?.forms;
    if (!b) return null;
    const linked = b.links.filter(l => l.linked);
    return (
      <Panel title={stretchLabel(b.fromName, b.toName)} sub={strip.label}>
        <Block>
          <Fact label={GAPS_OFF_SCHEDULE_LABEL} value={`${percentText(b.fromBadShare)} to ${percentText(b.toBadShare)}`} />
        </Block>
        <Block title={linked.length ? LINKED_TO_TITLE : LIVE_NOTHING_LINKED}>
          {b.links.map(l => (
            <Fact key={l.kind} label={`${l.value == null ? NOT_MEASURED_LABEL : l.linked ? LINKED_LABEL : NOT_LINKED_LABEL}: ${LINK_LABELS[l.kind]}`} value={l.value == null ? '' : linkValueText(l.kind, l.value)} />
          ))}
        </Block>
      </Panel>
    );
  }

  const s = stops.get(sel.stopId);
  if (!s) return null;
  const bunch = bunchBand?.stops.find(x => x.stopId === s.stopId);
  const extra = v3.extraWait?.[band]?.find(x => x.directionId === sel.dir && x.stopId === s.stopId);
  const into = buildup?.stretches.find(x => x.toStopId === s.stopId);
  return (
    <Panel title={s.name} sub={strip.label}>
      <Block>
        {s.n > 0 && s.delayMin != null ? (
          <>
            <Fact label={DELAY_LEGEND_TITLE} value={delayText(s.delayMin)} />
            {s.lateShare != null && <Fact label={LATE_LABEL} value={percentText(s.lateShare)} sub={`of ${countText(s.n)} departures`} />}
          </>
        ) : <Fact label={DELAY_LEGEND_TITLE} value={NOT_MEASURED_VALUE} />}
        {s.uncertain && <p className="mt-2 text-xs text-[var(--text-dim)]">{LIVE_LESS_EXACT_HERE}</p>}
      </Block>
      {bunch && bunch.n > 0 && (
        <Block>
          <Fact label={TOO_CLOSE_LABEL} value={percentText(bunch.bunchedShare)} />
          <Fact label={TOO_FAR_LABEL} value={percentText(bunch.gappedShare)} sub={`${countText(bunch.n)} gaps`} />
        </Block>
      )}
      {extra && (
        <Block>
          <Fact label={EXTRA_WAIT_LABEL} value={minutesText(Math.max(0, extra.extraWaitMin))} sub={scheduledEveryText(extra.scheduledGapMin)} />
        </Block>
      )}
      {into && into.n > 0 && (
        <Block title={stretchLabel(into.fromName, into.toName)}>
          <Fact label={TYPICAL_ADDED} value={mins(into.medianAddedMin)} />
          <Fact label={GROWS_LABEL} value={percentText(into.growShare)} sub={`of ${countText(into.n)}`} />
        </Block>
      )}
    </Panel>
  );
}

function Panel({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <Card as="aside" tone="surface" padding="tight" className="min-w-0 lg:sticky lg:top-4" aria-live="polite">
      <h3 className="text-lg font-black leading-tight">{title}</h3>
      <div className="mt-0.5 text-xs text-[var(--text-dim)]">{sub}</div>
      <div className="mt-3">{children}</div>
    </Card>
  );
}

export function Main({ v3, band, dir, uncertain, sel, setSel }: {
  v3: LiveV3; band: DashboardBand; dir: number | null; uncertain: UncertainStart[]; sel: Selection; setSel: (s: Selection) => void;
}) {
  const data = liveBandData(v3, band);
  const dirs = dirsOf(v3, dir);
  const stops = useMemo(() => directionStopsById(v3, sel.dir, band, uncertain), [v3, sel.dir, band, uncertain]);
  return (
    <div id="x-strip" className="mt-6 scroll-mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-8">
        {dirs.map(d => (
          <div key={d} className="min-w-0">
            <SubsectionTitle className="mb-1">{v3.directionLabels[String(d)]}</SubsectionTitle>
            <DirectionStrip
              v3={v3} directionId={d} band={band} uncertain={uncertain}
              selectedId={sel.dir === d && sel.kind === 'stop' ? sel.stopId : null}
              onSelect={stopId => setSel({ dir: d, kind: 'stop', stopId })}
              selectedStretch={sel.dir === d && sel.kind === 'stretch' ? sel.mode : null}
              onSelectStretch={mode => setSel({ dir: d, kind: 'stretch', mode })}
            />
          </div>
        ))}
      </div>
      <DetailPanel v3={v3} band={band} sel={sel} stops={stops} data={data} />
    </div>
  );
}
