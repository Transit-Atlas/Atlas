import { useState, type ReactNode } from 'react';
import { LINK_LABELS, bunchingSentence, linkValueText, type DashboardBand, type DashboardBunchingBand, type LiveV3, type UncertainStart } from '../../../../../shared/liveDashboard';
import type { LiveGaps, StopGaps } from '../../../../hooks/useLiveGaps';
import { isMajorStop, shortStopName } from '../../../../../shared/stopLabel';
import GapsChart from '../../../../components/charts/GapsChart';
import ProfileBars, { sharedScale, type ProfilePoint } from '../../../../components/charts/ProfileBars';
import DirectionStrip, { StripsLegend } from '../DirectionStrip';
import { branchNamesWrap } from '../BranchStrip';
import { allBranchStops, branchStripFromV3, columnsOf } from '../branchStripModel';
import PerPeriod from './PerPeriod';
import { periodBandsShown } from './figures';
import Section from './Section';
import Tag from '../../../../components/ui/Tag';
import { LIVE_NOTHING_LINKED, GAPS_THROUGH_DAY_HEADING, STOP_COLUMN, LIVE_BUNCHING_INTRO, LIVE_BUNCHING_CHART_CAPTION, SHARE_OF_GAPS_AXIS, FORMS_HERE_MARK, BIGGEST_RISE_MARK } from '../../../../../shared/noticeCopy';
import { percentText } from '../../../../../shared/numberText';

import { BUNCHING_FORMS_TITLE, BY_TIME_OF_DAY_TITLE, GAPS_OFF_SCHEDULE_LABEL, LINKED_LABEL, LINKED_TO_TITLE, NOT_LINKED_LABEL, NOT_MEASURED_LABEL, TOO_CLOSE_LABEL, TOO_FAR_LABEL } from '../../../../../shared/liveWording';
import { SubsectionTitle } from '../../../../components/ui/PageTitle';
import { LIVE_CHART_MIN_TRIPS, LIVE_MIN_SAMPLE } from '../../../../../shared/rules/live';
/** The one derivation of where bunching forms, so every surface draws the same numbers. */
export function bunchingModel(v3: LiveV3, dir: number | null, band: DashboardBand) {
  const rows = v3.bunching.filter(b => dir == null || b.directionId === dir).sort((a, b) => a.directionId - b.directionId);
  const pointsOf = (data: DashboardBunchingBand): ProfilePoint[] => data.stops.filter(s => s.n >= LIVE_CHART_MIN_TRIPS).map(s => ({ label: s.name, short: shortStopName(s.name), major: isMajorStop(s.name), y: s.bunchedShare, y2: s.gappedShare, n: s.n }));
  const scale = sharedScale(rows.flatMap(b => (b.bands[band] ? [pointsOf(b.bands[band])] : [])));
  return { rows, pointsOf, scale };
}

/** Gaps through the day at one stop of one direction: where bunching forms by default, any measured stop on request. */
function GapsBlock({ data, gaps, label }: { data: DashboardBunchingBand; gaps: Record<string, StopGaps> | undefined; label: string }) {
  const options = data.stops.filter(s => s.n >= LIVE_MIN_SAMPLE && gaps?.[s.stopId]);
  const preferred = [data.forms?.toStopId, data.biggestRise?.toStopId].find(id => id && options.some(o => o.stopId === id))
    ?? [...options].sort((a, b) => b.badShare - a.badShare)[0]?.stopId;
  const [picked, setPicked] = useState<string | null>(null);
  const stopId = picked ?? preferred;
  const stop = options.find(o => o.stopId === stopId);
  if (!gaps || !stop) return null;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-black">{GAPS_THROUGH_DAY_HEADING}</h4>
        <label className="text-xs text-[var(--text-muted)]">
          <span className="sr-only">{STOP_COLUMN}</span>
          <select value={stop.stopId} onChange={e => setPicked(e.target.value)} className="h-6 max-w-[16rem] rounded-md border border-[var(--border-primary)] bg-[var(--bg-app)] px-1.5 text-xs text-[var(--text-secondary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
            {options.map(o => <option key={o.stopId} value={o.stopId}>{o.name}</option>)}
          </select>
        </label>
      </div>
      <GapsChart gaps={gaps[stop.stopId]} ariaLabel={`${label}: every gap between vehicles at ${stop.name} through the day, against the schedule.`} />
    </div>
  );
}

/**
 * B4: where and why bunching forms. "Linked to", never "caused by". `full` is the Full analysis section (intro, a
 * sentence per direction, the gaps chart with its stop picker, what it is linked to, the answer for each time of
 * day); `compact` is the Explore section (the chart only), which keeps its own section id and guards the content
 * with `boundary`. `gaps` is only used by `full`.
 */
/** The track the bunching strips draw (a constant, so the key's memo holds). */
const BUNCHING_ONLY = ['bunching'] as const;

export default function BunchingSection({ v3, dir, band, gaps, detail, boundary, uncertain = [] }: { v3: LiveV3; dir: number | null; band: DashboardBand; gaps?: LiveGaps | null; detail: 'full' | 'compact'; boundary?: string; uncertain?: UncertainStart[] }): ReactNode {
  const full = detail === 'full';
  // Full analysis draws the route strip at every width; on phones it is the strip's own compact vertical line (CIV-502).
  const { rows, pointsOf } = bunchingModel(v3, dir, band);
  // The bar chart (Explore) draws the SAME stops as the strip, in its column order: the main pattern plus the stops only a branch serves.
  const chartOf = (directionId: number, data: DashboardBunchingBand): { points: ProfilePoint[]; ids: string[] } => {
    const model = branchStripFromV3(v3, directionId, band, uncertain);
    if (!model) return { points: pointsOf(data), ids: data.stops.filter(x => x.n >= LIVE_CHART_MIN_TRIPS).map(x => x.stopId) };
    const byId = new Map(allBranchStops(model).map(x => [x.stopId, x]));
    const shown = columnsOf(model.lines).flatMap(id => { const x = byId.get(id); return x && x.bunchingShare != null && (x.bunchingN ?? x.n) >= LIVE_CHART_MIN_TRIPS ? [x] : []; });
    return {
      ids: shown.map(x => x.stopId),
      points: shown.map(x => ({ label: x.name, short: shortStopName(x.name), major: isMajorStop(x.name), y: x.bunchedShare ?? x.bunchingShare!, y2: x.bunchedShare != null ? x.gappedShare ?? 0 : undefined, n: x.bunchingN ?? x.n })),
    };
  };
  const scale = sharedScale(rows.flatMap(b => (b.bands[band] ? [chartOf(b.directionId, b.bands[band]).points] : [])));
  const models = full ? rows.map(b => branchStripFromV3(v3, b.directionId, band, uncertain)) : [];
  const reserveBracket = rows.some(b => b.bands[band]?.kind === 'forms' && b.bands[band]?.forms);
  const twoLineNames = models.some(m => m && branchNamesWrap(m));
  return (
    <Section id={full ? 'b4' : 'x-bunching'} title={BUNCHING_FORMS_TITLE} shrink={!full} boundary={boundary}>
      {full && <p className="mt-2 text-sm text-[var(--text-muted)]">{LIVE_BUNCHING_INTRO}</p>}
      {/* One key above the directions' strips, not one under each (CIV-1448). */}
      {full && <StripsLegend v3={v3} directionIds={rows.filter(b => b.bands[band]).map(b => b.directionId)} band={band} uncertain={uncertain} modes={BUNCHING_ONLY} />}
      <div className={`mt-4 grid ${full ? 'gap-6' : 'gap-x-10 gap-y-8'} ${rows.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {rows.map(b => {
          const label = v3.directionLabels[String(b.directionId)];
          const data: DashboardBunchingBand | undefined = b.bands[band];
          if (!data) return null;
          const { points, ids } = chartOf(b.directionId, data);
          // The marked stretch: where bunching forms. Full analysis marks nothing when no single stretch steps up (the strip and the sentence follow `kind`); Explore also shows the biggest rise.
          const stretch = full ? (data.kind === 'forms' ? data.forms : null) : data.forms ?? data.biggestRise;
          const markIdx = stretch ? ids.indexOf(stretch.toStopId) : -1;
          const linked = stretch?.links.filter(l => l.linked) ?? [];
          return (
            <div key={b.directionId} className="min-w-0">
              <SubsectionTitle>{label}</SubsectionTitle>
              {full && <DirectionStrip className="mt-2" v3={v3} directionId={b.directionId} band={band} uncertain={uncertain} modes={['bunching']} legend={false} reserveBracket={reserveBracket} twoLineNames={twoLineNames} />}
              {!full && points.length > 1 && (
                <ProfileBars
                  ariaLabel={`${label}: share of gaps that are too close together or too far apart, stop by stop.`}
                  points={points}
                  formatY={y => percentText(y)}
                  unit="gaps"
                  valueHeader={GAPS_OFF_SCHEDULE_LABEL}
                  caption={LIVE_BUNCHING_CHART_CAPTION}
                  axisTitle={SHARE_OF_GAPS_AXIS}
                  scale={scale}
                  series={[{ name: TOO_CLOSE_LABEL, color: 'var(--strip-bunching-2)' }, { name: TOO_FAR_LABEL, color: 'var(--strip-bunching-1)' }]}
                  marks={markIdx >= 0 ? [{ index: markIdx, label: data.kind === 'forms' ? FORMS_HERE_MARK : BIGGEST_RISE_MARK }] : []}
                />
              )}
              {full && stretch && <p className="mt-2 text-sm leading-6">{bunchingSentence(label, data)}</p>}
              {full && <GapsBlock data={data} gaps={gaps?.directions[String(b.directionId)]} label={label} />}
              {full && stretch && (
                <>
                  <h4 className="mt-3 text-sm font-black">{linked.length ? LINKED_TO_TITLE : LIVE_NOTHING_LINKED}</h4>
                  <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0 [&>li]:max-w-full">
                    {stretch.links.map(l => (
                      <li key={l.kind}>
                        <Tag tone={l.linked ? 'accent' : 'quiet'} size="sm" className={`!block !rounded-xl !px-2.5 !py-1 text-xs leading-4 ${l.linked ? '' : 'font-normal text-[var(--text-dim)]'}`}>
                          {LINK_LABELS[l.kind]}: {l.value == null ? NOT_MEASURED_LABEL : l.linked ? LINKED_LABEL : NOT_LINKED_LABEL} ({linkValueText(l.kind, l.value)})
                        </Tag>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {full && (
                <PerPeriod
                  title={BY_TIME_OF_DAY_TITLE}
                  rows={periodBandsShown(v3).flatMap(([k, name]) => {
                    const pb = b.bands[k];
                    if (!pb || pb.kind == null) return [];
                    const text = pb.kind === 'forms' && pb.forms ? `forms by ${shortStopName(pb.forms.toName)}` : pb.kind === 'gradual' ? 'builds slowly, no single stretch' : 'stays close to the schedule';
                    return [{ key: k, label: name, text }];
                  })}
                />
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}
