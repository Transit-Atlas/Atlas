import { Fragment, useCallback, useId, useMemo, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { CURSOR_POINTER, NO_READING_CSS } from '../../../styles';
import { useElementWidth } from '../../../hooks/useElementWidth';
import DataTable from '../../../components/ui/DataTable';
import { NARROW_PHONE_MEDIA_QUERY, useMediaQuery } from '../../../hooks/useMediaQuery';
import { LEGEND_LAST_STEP_TAIL, LEGEND_TITLE, LESS_EXACT, MIN_N, NOT_MEASURED_CELL, NOT_MEASURED_KEY, SHOW_KEY_STOPS, STRIP_COLUMNS, STRIP_ROLE, TRACK_NAME, fewerThanText, gapsOffText, showAllStopsText, stripTableCaption, bunchParts, delayText, legendSteps, shownDelayMin, stepLabel, keyStops, labelLines, labelWidth, pickLabels, stepColor, stopDetail, stopStep, isFadedStop, stopValue, stretchSpan, stripSummary, type RouteStripMode, type RouteStripStop, type RouteStripStretch, type Step, type StretchSpan, stripLegendFlags } from './routeStripModel';
import { shortStopName, stretchLabel, stripStopName } from '../../../../shared/stopLabel';
import { percentText, countText } from '../../../../shared/numberText';
import { NOTE_COLUMN } from '../../../../shared/noticeCopy';

export type { RouteStripMode, RouteStripStop, RouteStripStretch } from './routeStripModel';

export interface RouteStripProps {
  /** The direction's stops in route order. */
  stops: readonly RouteStripStop[];
  /** The tracks to draw, top to bottom, on the same stop positions. Default: delay, then bunching. */
  modes?: readonly RouteStripMode[];
  /** "Southbound": used in the screen-reader summary and the table caption. */
  directionLabel: string;
  /** Where delay starts to build up (marked on the delay track). */
  delaysStart?: RouteStripStretch | null;
  /** Where bunching forms (marked on the bunching track). */
  bunchingForms?: RouteStripStretch | null;
  /** Stops measured fewer times than this are faded. Default 30. */
  minN?: number;
  /** Draw the key under the strip (default). A section that draws several strips passes false and shows one StripsLegend under them all (CIV-1448). */
  legend?: boolean;
  /** The strip becomes a vertical list on phones (screens under 480px wide), or when its own column is narrower than this (px). Default 360. */
  verticalBelow?: number;
  className?: string;
  /** A stop the parent has picked (by position): drawn marked, and kept when the pointer leaves. Optional: without it the strip only shows hover. */
  selected?: number | null;
  /** Called with the stop's position when a stop is clicked, tapped, or chosen with Enter. */
  onSelect?: (index: number) => void;
  /** The track whose marked stretch is picked, drawn marked. */
  selectedStretch?: RouteStripMode | null;
  /** Called when a marked stretch's bracket is clicked. */
  onSelectStretch?: (mode: RouteStripMode) => void;
}

const INSET = 10;
const GUTTER = 72;
const MARK_H = 26;
const LINE_H = 24;

/**
 * The strip's focusable box, shared by the straight and the branch strip (CIV-2083): arrow keys move between stops,
 * leaving the box clears the picked stop, and the picked stop is read out to screen readers.
 */
export function StripFrame({ frameRef, summary, tableId, onKey, onLeave, liveId, announce, children }: { frameRef: Ref<HTMLDivElement>; summary: string; tableId: string; onKey: (e: KeyboardEvent<HTMLDivElement>) => void; onLeave: () => void; liveId: string; announce: string; children: ReactNode }) {
  return (
    <div
      ref={frameRef}
      role="group"
      aria-roledescription={STRIP_ROLE}
      aria-label={summary}
      aria-describedby={tableId}
      tabIndex={0}
      onKeyDown={onKey}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onLeave(); }}
      className="relative rounded-md outline-offset-4 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    >
      <span id={liveId} className="sr-only" aria-live="polite">{announce}</span>
      {children}
    </div>
  );
}

export function swatchStyle(mode: RouteStripMode, step: Step | null, uncertain: boolean): CSSProperties {
  // CIV-5736: no reading is plain faint grey, as on the map and in the key.
  if (step == null) return { background: NO_READING_CSS };
  const c = stepColor(mode, step);
  if (uncertain) return { background: `repeating-linear-gradient(135deg, ${c} 0 1.5px, transparent 1.5px 3.5px)`, border: `1.5px solid ${c}` };
  return { background: c, outline: '1px solid var(--strip-ring)' };
}

export function Swatch({ mode, step, uncertain = false, faded = false }: { mode: RouteStripMode; step: Step | null; uncertain?: boolean; faded?: boolean }) {
  return <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ ...swatchStyle(mode, step, uncertain), opacity: faded ? 0.35 : 1 }} />;
}

/**
 * The key under a strip: one line that wraps only where it runs out of room (phones), each key kept together. Shared
 * by the straight and the branch strip so the two always read the same.
 */
export function StripLegend({ modes, anyUncertain, anyFaded, anyMissing, anyEarly = true, minN }: { modes: readonly RouteStripMode[]; anyUncertain: boolean; anyFaded: boolean; anyMissing: boolean; /** Whether a dot on this strip is in the early step: the key lists "1+ min early" only then. */ anyEarly?: boolean; minN: number }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-legend)]">
      {modes.map(mode => (
        <span key={mode} className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="w-full font-bold text-[var(--text-secondary)] sm:w-auto">{LEGEND_TITLE[mode]}:</span>
          {legendSteps(mode).filter(step => step !== 'early' || anyEarly).map((step, i, shown) => (
            <span key={step} className="inline-flex items-center gap-1"><Swatch mode={mode} step={step} />{stepLabel(mode, step)}{i === shown.length - 1 ? LEGEND_LAST_STEP_TAIL[mode] ?? '' : ''}</span>
          ))}
        </span>
      ))}
      {anyUncertain && <span className="inline-flex items-center gap-1.5"><Swatch mode={modes[0]} step={1} uncertain />{LESS_EXACT}</span>}
      {anyFaded && <span className="inline-flex items-center gap-1.5"><Swatch mode={modes[0]} step={1} faded />{fewerThanText(minN)}</span>}
      {anyMissing && <span className="inline-flex items-center gap-1.5"><Swatch mode={modes[0]} step={null} />{NOT_MEASURED_KEY}</span>}
    </div>
  );
}

function valueText(stop: RouteStripStop, mode: RouteStripMode): string {
  const v = mode === 'delay' ? (stop.n > 0 ? shownDelayMin(stop) : null) : stopValue(stop, mode);
  if (v == null) return NOT_MEASURED_CELL;
  return mode === 'delay' ? delayText(v) : gapsOffText(percentText(v));
}

/** One track's colours and marked stretch. */
interface Track {
  mode: RouteStripMode;
  steps: (Step | null)[];
  stretch: StretchSpan | null;
  faded: (s: RouteStripStop) => boolean;
}

/**
 * One direction of a route as lines of stops on the same positions: a delay track and a bunching track, each coloured
 * by its own three-step scale and with its own marked stretch ("Delays start", "Bunching forms"), sharing one row of
 * stop names. Wide: horizontal lines with the terminals, the marked stretches' ends and a few evenly spaced stops named.
 * On phones, or in a column narrower than `verticalBelow` px: a compact vertical line per track with the key stops
 * named, and a "Show all stops" switch for the full list. The strip is one focusable unit: its label sums it up, the
 * arrow keys step through the stops, and the same figures are in a table for screen readers.
 */
export default function RouteStrip({ stops, modes = ['delay', 'bunching'], directionLabel, delaysStart, bunchingForms, minN = MIN_N, legend: showLegend = true, verticalBelow = 360, className = '', selected = null, onSelect, selectedStretch = null, onSelectStretch }: RouteStripProps) {
  const [ref, width] = useElementWidth();
  const [active, setActive] = useState<number | null>(null);
  const [allStops, setAllStops] = useState(false);
  const liveId = useId();
  const tableId = useId();
  const tracks: Track[] = useMemo(() => modes.map(mode => ({
    mode,
    steps: stops.map(s => stopStep(s, mode)),
    stretch: mode === 'delay' ? stretchSpan(stops, delaysStart, 'delaysStart') : stretchSpan(stops, bunchingForms, 'bunchingForms'),
    faded: (s: RouteStripStop) => isFadedStop(s, mode, minN),
  })), [modes, stops, delaysStart, bunchingForms, minN]);
  const summary = useMemo(() => tracks.map((t, k) => {
    const text = stripSummary(stops, t.mode, directionLabel, t.stretch);
    return k < tracks.length - 1 ? text.replace(/ Use the left and right arrow keys to hear each stop\.$/, '') : text;
  }).join(' '), [tracks, stops, directionLabel]);
  const phone = useMediaQuery(NARROW_PHONE_MEDIA_QUERY);
  const vertical = phone || (width > 0 && width < verticalBelow);
  const count = stops.length;
  const flags = useMemo(() => stripLegendFlags(stops, modes, minN), [stops, modes, minN]);

  const onKey = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const next = (i: number) => { e.preventDefault(); setActive(Math.max(0, Math.min(count - 1, i))); };
    const prevKey = vertical ? 'ArrowUp' : 'ArrowLeft';
    const nextKey = vertical ? 'ArrowDown' : 'ArrowRight';
    if (e.key === nextKey || (vertical && e.key === 'ArrowRight') || (!vertical && e.key === 'ArrowDown')) next(active == null ? 0 : active + 1);
    else if (e.key === prevKey || (vertical && e.key === 'ArrowLeft') || (!vertical && e.key === 'ArrowUp')) next(active == null ? count - 1 : active - 1);
    else if (e.key === 'Home') next(0);
    else if (e.key === 'End') next(count - 1);
    else if (e.key === 'Escape') setActive(null);
    else if ((e.key === 'Enter' || e.key === ' ') && active != null && onSelect) { e.preventDefault(); onSelect(active); }
  }, [active, count, vertical, onSelect]);
  // Vertical lists only call this on a click or tap, so it is where a pick is reported.
  const pickStop = useCallback((i: number | null) => { setActive(i); if (i != null) onSelect?.(i); }, [onSelect]);

  const activeStop = active != null ? stops[active] : null;
  const announce = activeStop ? `${activeStop.name}. ${stopDetail(activeStop).lines.join('. ')}.` : '';

  // Horizontal geometry: track names sit in a left gutter, the stops share one set of x positions.
  const plotW = Math.max(0, width - GUTTER);
  const inner = Math.max(0, plotW - INSET * 2);
  const xs = useMemo(() => stops.map((_, i) => GUTTER + INSET + (count > 1 ? (i * inner) / (count - 1) : inner / 2)), [stops, count, inner]);
  const spacing = count > 1 ? inner / (count - 1) : inner;
  const dot = Math.max(6, Math.min(12, Math.floor(spacing - 3)));
  const labelText = useMemo(() => stops.map(s => stripStopName(s.name)), [stops]);
  const priority = useMemo(() => tracks.flatMap(t => (t.stretch ? [t.stretch.from, t.stretch.to] : [])), [tracks]);
  const labels = useMemo(() => {
    if (vertical || width === 0) return [];
    const majors = Math.max(3, Math.min(6, Math.floor(plotW / 150)));
    return pickLabels({ xs: xs.map(x => x - GUTTER), widths: labelText.map(t => labelWidth(t)), width: plotW, priority, majors });
  }, [vertical, width, plotW, xs, labelText, priority]);

  // Labels wrap to show the full name, so the label row grows with the longest one shown.
  const LABEL_LINE = 16;
  const labelRows = Math.max(1, ...labels.map(i => labelLines(labelText[i])));
  const trackTop = (k: number) => k * (MARK_H + LINE_H);
  const lineY = (k: number) => trackTop(k) + MARK_H + LINE_H / 2;
  const labelsTop = tracks.length * (MARK_H + LINE_H);

  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((x - GUTTER - INSET) / (inner || 1)) * (count - 1));
    const at = Math.max(0, Math.min(count - 1, i));
    setActive(at);
    if (e.type === 'pointerdown') onSelect?.(at);
  };

  const legend = showLegend ? <StripLegend modes={modes} {...flags} minN={minN} /> : null;

  const table = (
    <div id={tableId} className="sr-only">
        <DataTable
          caption={stripTableCaption(directionLabel)}
          rows={stops.map((s, i) => ({ s, i }))}
          rowKey={r => `${r.s.stopId}-${r.i}`}
          columns={[
            { key: 'stop', header: STRIP_COLUMNS.stop, rowHeader: true, className: 'font-normal', cell: r => r.s.name },
            { key: 'delay', header: STRIP_COLUMNS.delay, cell: r => (shownDelayMin(r.s) != null && r.s.n > 0 ? delayText(shownDelayMin(r.s)!) : NOT_MEASURED_CELL) },
            { key: 'late', header: STRIP_COLUMNS.late, cell: r => (r.s.lateShare != null && r.s.n > 0 ? percentText(r.s.lateShare) : NOT_MEASURED_CELL) },
            { key: 'bunch', header: STRIP_COLUMNS.bunch, cell: r => { const b = bunchParts(r.s); return b ? `${b.total}%` : NOT_MEASURED_CELL; } },
            { key: 'n', header: STRIP_COLUMNS.n, cell: r => countText(r.s.n) },
            { key: 'note', header: NOTE_COLUMN, cell: r => [r.s.uncertain ? 'less exact' : '', r.s.n < minN ? 'few departures' : ''].filter(Boolean).join(', ') },
          ]}
        />
    </div>
  );

  return (
    <figure className={`m-0 min-w-0 ${className}`.trim()}>
      <StripFrame frameRef={ref} summary={summary} tableId={tableId} onKey={onKey} onLeave={() => setActive(null)} liveId={liveId} announce={announce}>
        {vertical ? (
          allStops
            ? <VerticalList stops={stops} tracks={tracks} phone={phone} active={active ?? selected} setActive={pickStop} />
            : <CompactList stops={stops} tracks={tracks} active={active ?? selected} setActive={pickStop} showDetail={!onSelect} />
        ) : width > 0 && count > 0 ? (
          <div
            className="relative touch-pan-y select-none"
            style={{ height: labelsTop + 4 + labelRows * LABEL_LINE }}
            onPointerMove={e => { if (e.pointerType === 'mouse') pickAt(e); }}
            onPointerDown={pickAt}
            onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(null); }}
            aria-hidden="true"
          >
            {active != null && <div className="pointer-events-none absolute rounded-md bg-[var(--bg-btn-hover)] opacity-60" style={{ left: xs[active] - Math.max(8, spacing / 2), width: Math.max(16, spacing), top: MARK_H - 4, height: labelsTop - MARK_H + 8 }} />}
            {selected != null && xs[selected] != null && <div className="pointer-events-none absolute rounded-md bg-[var(--accent-selected-bg)]" style={{ left: xs[selected] - Math.max(8, spacing / 2), width: Math.max(16, spacing), top: MARK_H - 4, height: labelsTop - MARK_H + 8 }} />}
            {tracks.map((t, k) => (
              <Fragment key={t.mode}>
                <span className="absolute left-0 text-xs font-bold text-[var(--text-secondary)]" style={{ top: lineY(k) - 8, width: GUTTER - 8 }}>{TRACK_NAME[t.mode]}</span>
                {t.stretch && (() => {
                  const pick = onSelectStretch ? (e: PointerEvent<HTMLElement>) => { e.stopPropagation(); onSelectStretch(t.mode); } : undefined;
                  const bracketLeft = xs[t.stretch.from] - 7, bracketRight = xs[t.stretch.to] + 7;
                  const fromLeft = xs[t.stretch.from] < GUTTER + plotW / 2;
                  // The name starts at the bracket's left end (or ends at its right end) but never leaves this strip: the gap
                  // beside it gives way, so a long name slides back inside instead of running into the next column (CIV-910).
                  const gap = <span aria-hidden="true" style={{ flex: `0 1 ${Math.max(0, fromLeft ? bracketLeft : width - bracketRight)}px`, minWidth: 0 }} />;
                  const name = (
                    <span className={`max-w-full text-xs font-bold text-[var(--text-primary)] ${fromLeft ? '' : 'text-right'} ${onSelectStretch ? `pointer-events-auto ${CURSOR_POINTER}` : ''}`} style={{ flex: 'none' }} onPointerDown={pick}>
                      {labels.includes(t.stretch.from) && labels.includes(t.stretch.to) ? t.stretch.label : `${t.stretch.label}: ${stretchLabel(stops[t.stretch.from].name, stops[t.stretch.to].name)}`}
                    </span>
                  );
                  return (
                    <>
                      <div
                        className={`absolute ${onSelectStretch ? CURSOR_POINTER : 'pointer-events-none'}`}
                        style={{ left: bracketLeft, width: bracketRight - bracketLeft, top: trackTop(k) + 4, height: MARK_H - 4 }}
                        onPointerDown={pick}
                      >
                        <div className={`absolute inset-x-0 bottom-0 h-2 rounded-t-sm border-x-2 border-t-2 ${selectedStretch === t.mode ? 'border-[var(--accent)]' : 'border-[var(--text-secondary)]'}`} />
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 flex items-end" style={{ top: trackTop(k) + 4, height: MARK_H - 4 - 12, justifyContent: fromLeft ? 'flex-start' : 'flex-end' }}>
                        {fromLeft ? <>{gap}{name}</> : <>{name}{gap}</>}
                      </div>
                    </>
                  );
                })()}
                <div className="absolute rounded-full bg-[var(--text-dim)] opacity-40" style={{ left: GUTTER + INSET, right: INSET, top: lineY(k) - 1, height: 2 }} />
                {stops.map((s, i) => (
                  <span
                    key={`${s.stopId}-${i}`}
                    className="absolute rounded-full transition-transform"
                    style={{
                      ...swatchStyle(t.mode, t.steps[i], !!s.uncertain),
                      width: dot, height: dot, left: xs[i] - dot / 2, top: lineY(k) - dot / 2,
                      opacity: t.faded(s) ? 0.35 : 1,
                      transform: active === i ? 'scale(1.45)' : undefined,
                      outline: active === i ? '2px solid var(--text-primary)' : undefined,
                      outlineOffset: 2,
                    }}
                  />
                ))}
              </Fragment>
            ))}
            {labels.map(i => {
              const w = labelWidth(labelText[i]);
              const left = i === 0 ? GUTTER : i === count - 1 ? width - w : Math.max(GUTTER, Math.min(width - w, xs[i] - w / 2));
              const end = tracks.some(t => t.stretch && (i === t.stretch.from || i === t.stretch.to));
              return (
                <span
                  key={i}
                  className={`absolute whitespace-normal break-words text-xs leading-4 ${end ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-dim)]'} ${i === 0 ? 'text-left' : i === count - 1 ? 'text-right' : 'text-center'}`}
                  style={{ left, width: w, top: labelsTop }}
                >{labelText[i]}</span>
              );
            })}
            {activeStop && active != null && <Tooltip stop={activeStop} x={xs[active]} width={width} top={labelsTop + 6 + labelRows * LABEL_LINE} />}
          </div>
        ) : null}
      </StripFrame>
      {vertical && count > 2 && (
        <button type="button" onClick={() => setAllStops(v => !v)} aria-expanded={allStops} className="mt-2 text-xs font-bold text-[var(--accent)]">
          {allStops ? SHOW_KEY_STOPS : showAllStopsText(count)}
        </button>
      )}
      {legend}
      {table}
    </figure>
  );
}

export function Tooltip({ stop, x, width, top }: { stop: RouteStripStop; x: number; width: number; top: number }) {
  const w = Math.min(260, width);
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  const d = stopDetail(stop);
  return (
    <div className="pointer-events-none absolute z-10 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-header)] px-3 py-2 text-xs" style={{ left, top, width: w }}>
      <div className="font-bold text-[var(--text-primary)]">{d.name}</div>
      {d.lines.map(l => <div key={l} className="mt-0.5 text-[var(--text-secondary)]">{l}</div>)}
    </div>
  );
}

/** Columns of dots for the vertical layouts: one per track, side by side, each on its own line. */
/** Phone strips: the x of each track's dots, and where stop names start. Shared by the straight and the branching strip. */
export const COL_X = [16, 70];
export const NAME_LEFT = 94;

function TrackDots({ tracks, s, i, last, size, active, centred }: { tracks: readonly Track[]; s: RouteStripStop; i: number; last: number; size: number; active: boolean; centred: string }) {
  return (
    <>
      {tracks.map((t, k) => {
        const inStretch = t.stretch != null && i >= t.stretch.from && i <= t.stretch.to;
        return (
          <Fragment key={t.mode}>
            <span className="pointer-events-none absolute w-0.5 bg-[var(--text-dim)] opacity-40" style={{ left: COL_X[k] - 1, top: i === 0 ? centred : 0, bottom: i === last ? `calc(100% - ${centred})` : 0 }} />
            {inStretch && <StretchBracketPiece track={k} first={i === t.stretch!.from} last={i === t.stretch!.to} centred={centred} />}
            <span
              className="absolute rounded-full"
              style={{ ...swatchStyle(t.mode, t.steps[i], !!s.uncertain), width: size, height: size, left: COL_X[k] - size / 2, top: `calc(${centred} - ${size / 2}px)`, opacity: t.faded(s) ? 0.35 : 1, outline: active ? '2px solid var(--text-primary)' : undefined, outlineOffset: 2 }}
            />
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * One row's piece of a marked stretch's bracket on a phone strip: a bar beside the track's dots, with a tick at the
 * stretch's first and last stop. Shared by the straight and the branching strip.
 */
export function StretchBracketPiece({ track, first, last, centred }: { track: number; first: boolean; last: boolean; centred: string }) {
  const bx = COL_X[track] + (track === 0 ? -10 : 10);
  return (
    <>
      <span className="pointer-events-none absolute w-0.5 bg-[var(--text-secondary)]" style={{ left: bx, top: first ? centred : 0, bottom: last ? `calc(100% - ${centred})` : 0 }} />
      {(first || last) && <span className="pointer-events-none absolute h-0.5 w-1.5 bg-[var(--text-secondary)]" style={{ left: track === 0 ? bx : bx - 5, top: centred }} />}
    </>
  );
}

/** A marked stretch's name ("Delays start", "Bunching forms"), on the stretch's first named row right after the stop name, beside the bracket's top tick. */
export function StretchNote({ children }: { children: ReactNode }) {
  return <span className="pointer-events-none shrink-0 whitespace-nowrap text-xs font-bold text-[var(--text-primary)]">{children}</span>;
}

function TrackHeads({ tracks }: { tracks: readonly Track[] }) {
  return (
    <div className="relative h-5 text-xs font-bold text-[var(--text-secondary)]" aria-hidden="true">
      {tracks.map((t, k) => <span key={t.mode} className={`absolute top-0 whitespace-nowrap ${k === 0 ? '' : '-translate-x-1/2'}`} style={{ left: k === 0 ? 0 : COL_X[k] }}>{TRACK_NAME[t.mode]}</span>)}
    </div>
  );
}

/** Where a track's marked stretch starts, as text beside that row. */
const stretchNote = (tracks: readonly Track[], i: number) => tracks.filter(t => t.stretch && i === t.stretch.from).map(t => t.stretch!.label).join(', ');

function VerticalList({ stops, tracks, phone, active, setActive }: {
  stops: readonly RouteStripStop[];
  tracks: readonly Track[];
  /** On a phone each row is a full-size tap (#1151). */
  phone: boolean;
  active: number | null;
  setActive: (i: number | null) => void;
}) {
  const last = stops.length - 1;
  return (
    <div aria-hidden="true">
      <TrackHeads tracks={tracks} />
      <ol className="m-0 list-none p-0">
        {stops.map((s, i) => {
          const isActive = active === i;
          const marked = tracks.some(t => t.stretch && i >= t.stretch.from && i <= t.stretch.to);
          const note = stretchNote(tracks, i);
          return (
            <li key={`${s.stopId}-${i}`} className="relative">
              <TrackDots tracks={tracks} s={s} i={i} last={last} size={11} active={isActive} centred="15px" />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setActive(isActive ? null : i)}
                className={`relative flex w-full items-start gap-2 rounded-md py-1 pr-1 text-left ${isActive ? 'bg-[var(--bg-hover)]' : ''}`}
                style={{ paddingLeft: NAME_LEFT, minHeight: phone ? PHONE_TAP_ROW : undefined }}
              >
                <span className="min-w-0 flex-1">
                  {note && <span className="block text-xs font-bold leading-5 text-[var(--text-primary)]">{note}</span>}
                  <span className={`block text-sm leading-5 ${i === 0 || i === last || marked ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{s.name}</span>
                  {isActive && stopDetail(s).lines.map(l => <span key={l} className="block text-xs leading-5 text-[var(--text-muted)]">{l}</span>)}
                </span>
                <span className="shrink-0 text-right text-xs leading-5 text-[var(--text-secondary)]">
                  {tracks.map(t => <span key={t.mode} className={`block ${t.faded(s) ? 'text-[var(--text-dim)]' : ''}`}>{valueText(s, t.mode)}</span>)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Phone (vertical) strips, straight and branching alike: row height and dot size of an unnamed and a named stop. */
export const ROW_DOT = 6;
export const ROW_NAMED = 22;
export const DOT_SMALL = 5;
export const DOT_NAMED = 10;
/** A "less exact" stop keeps the full dot even unnamed: its hatching does not show at the small size. */
export const phoneDotSize = (named: boolean, uncertain: boolean) => (named || uncertain ? DOT_NAMED : DOT_SMALL);
export const phoneRowHeight = (named: boolean, uncertain: boolean) => (named ? ROW_NAMED : uncertain ? DOT_NAMED + 2 : ROW_DOT);
/** A phone row you tap to pick one stop ("Show all stops"): 44px, the size of Live's other stop rows on phones (#1151). */
export const PHONE_TAP_ROW = 44;

/**
 * Phones: a vertical line per track, side by side, with only the key stops named (both ends, the marked stretches, a
 * few stations); the stops between are small unnamed dots. Tap anywhere on the lines to pick the nearest stop.
 */
function CompactList({ stops, tracks, active, setActive, showDetail = true }: {
  stops: readonly RouteStripStop[];
  tracks: readonly Track[];
  active: number | null;
  setActive: (i: number | null) => void;
  /** Off when the parent shows the picked stop's figures itself. */
  showDetail?: boolean;
}) {
  const named = useMemo(() => {
    const keep = new Set<number>();
    for (const t of tracks) for (const i of keyStops(stops, t.stretch)) keep.add(i);
    return keep;
  }, [stops, tracks]);
  const last = stops.length - 1;
  const height = (i: number) => phoneRowHeight(named.has(i), !!stops[i].uncertain);
  // A tap picks the stop whose row centre is nearest (rows with long names wrap, so measure them).
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const y = e.clientY;
    const rows = [...e.currentTarget.children].map(el => el.getBoundingClientRect());
    let best = 0;
    rows.forEach((r, i) => { if (Math.abs(r.top + r.height / 2 - y) < Math.abs(rows[best].top + rows[best].height / 2 - y)) best = i; });
    setActive(active === best ? null : best);
  };
  const activeStop = active != null ? stops[active] : null;
  return (
    <div aria-hidden="true">
      <TrackHeads tracks={tracks} />
      <div className="relative touch-pan-y select-none" onPointerDown={pick}>
        {stops.map((s, i) => {
          const isNamed = named.has(i);
          const marked = tracks.some(t => t.stretch && i >= t.stretch.from && i <= t.stretch.to);
          const note = stretchNote(tracks, i);
          return (
            <div key={`${s.stopId}-${i}`} className="relative flex items-center" style={{ minHeight: height(i) }}>
              <TrackDots tracks={tracks} s={s} i={i} last={last} size={phoneDotSize(isNamed, !!s.uncertain)} active={active === i} centred="50%" />
              {isNamed && (
                <span className="flex min-w-0 flex-1 items-baseline gap-2" style={{ marginLeft: NAME_LEFT }}>
                  <span className={`min-w-0 ${note ? '' : 'flex-1'} break-words py-0.5 text-sm leading-5 ${i === 0 || i === last || marked ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{shortStopName(s.name)}</span>
                  {note && <StretchNote>{note}</StretchNote>}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {showDetail && activeStop && (
        <div className="mt-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-header)] px-3 py-2 text-xs">
          <div className="font-bold text-[var(--text-primary)]">{stopDetail(activeStop).name}</div>
          {stopDetail(activeStop).lines.map(l => <div key={l} className="mt-0.5 text-[var(--text-secondary)]">{l}</div>)}
        </div>
      )}
    </div>
  );
}
