import { useId, useMemo, useState, type Key } from 'react';
import DataTable from '../ui/DataTable';
import Panel from '../ui/Panel';
import { CURSOR_ARROW, Z_PANEL } from '../../styles';
import { niceAxis } from './ProfileBars';
import { useElementWidth } from '../../hooks/useElementWidth';
import { AXIS_W } from './sparkParts';
import { CHART_LABEL, CHART_COUNT, CHART_TEXT, FADED_OPACITY, useActivePart } from './useActivePart';

/** One dot: a thing with two measures. */
export interface ScatterPoint {
  key: Key;
  /** Its name, as the dot's accessible name and the table's first column. */
  label: string;
  x: number;
  y: number;
  /** What the dot says, as one sentence (hover line and screen readers). */
  sentence: string;
  /** CIV-5322: what the thing is, one line under the sentence in the pop-up. */
  note?: string;
}

// CIV-5497 critic: room for a unit on the y ticks ("500 ms"), which the sparkline axis width clipped at the left edge.
const PAD = { top: 24, right: 12, bottom: 34, left: AXIS_W + 12 };
/** Label text's rough width per character and height, at the chart's 12px, for keeping names apart. */
const LABEL_CHAR_W = 6.6;
const LABEL_H = 14;
/** Dots closer than this cover each other, so the pointer can reach only the top one: its popup names them all (CIV-6679). */
const OVERLAP_PX = 8;
/** The last x tick's nudge right, when it carries the axis's unit (formatXEnd). */
const END_DX = 6;

/**
 * CIV-4928: where each dot's name goes: beside it, on whichever side (right, left, above, below) keeps it clear of every
 * name already placed, the dots and the plot's edges; where no side is clear, the nearest clear spot further out, with a
 * short leader line from the dot, so every dot is named and each name points to its own dot.
 */
export function placeDotLabels(dots: readonly LabelDot[], box: LabelBox) {
  // CIV-6679: the last dots placed can find no clear spot left (a phone). Then the dots left without a name go first, and the
  // search takes smaller steps and centred names too. CIV-6974: no line passes through another dot's name, as if to strike it
  // out, or over another line; a dot whose name fits no other way stays unnamed, and its pop-up names it.
  let best = placeInOrder(dots, dots, box);
  let order = dots;
  if (best.size < dots.length * MOSTLY_NAMED) return best;
  for (let tries = 0; best.size < dots.length && tries < RETRIES; tries++) {
    const placed = placeInOrder(dots, order, box, 2);
    if (placed.size > best.size) best = placed;
    order = [...order.filter(d => !placed.has(d.key)), ...order.filter(d => placed.has(d.key))];
  }
  return best;
}

type Spot = { x: number; y: number };
type DotLabel = PlacedName & { leader?: Spot };

/** Whether the straight line from `a` to `b` passes through `r`. */
function lineHits(a: Spot, b: Spot, r: Rect) {
  let from = 0, to = 1;
  for (const [step, room] of [[a.x - b.x, a.x - r.x1], [b.x - a.x, r.x2 - a.x], [a.y - b.y, a.y - r.y1], [b.y - a.y, r.y2 - a.y]]) {
    if (step === 0 && room < 0) return false;
    if (step < 0) from = Math.max(from, room / step);
    if (step > 0) to = Math.min(to, room / step);
  }
  return from < to;
}

/** Whether the lines `a`–`b` and `c`–`d` cross. */
function linesCross(a: Spot, b: Spot, c: Spot, d: Spot) {
  const side = (p: Spot, q: Spot, r: Spot) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

/** Where the line from the dot `from` to `to` leaves the dot: lines from two dots that sit on each other may cross under them. */
function offDot(from: Spot, to: Spot): Spot {
  const t = Math.min(1, OVERLAP_PX / (Math.hypot(to.x - from.x, to.y - from.y) || 1));
  return { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
}

/** How many more tries placeDotLabels makes to name every dot. */
const RETRIES = 24;
/** How far from its dot a name may sit. */
const FAR_PX = 160;
/** Under this share named on the first try, the chart is too full to name every dot, so it isn't tried again. */
const MOSTLY_NAMED = 0.3;
interface LabelDot { key: Key; label: string; x: number; y: number }
interface LabelBox { left: number; right: number; top: number; bottom: number }

/** One try at placeDotLabels, naming the dots in the order given; `finer` divides the search's steps, and above 1 a
 *  name further out may also sit centred over or under its line's end. */
function placeInOrder(dots: readonly LabelDot[], order: readonly LabelDot[], box: LabelBox, finer = 1) {
  const hit = (a: Rect, b: Rect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  // A leader line may not pass another dot (it would look like that dot's name).
  const nearSegment = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };
  // A dot sitting on this one can't be avoided by any line, so it doesn't count (CIV-6679: both went unnamed).
  const leaderCrosses = (from: { key: Key; x: number; y: number }, x2: number, y2: number) =>
    dots.some(o => o.key !== from.key && Math.hypot(o.x - from.x, o.y - from.y) >= OVERLAP_PX && nearSegment(o.x, o.y, from.x, from.y, x2, y2) < 8);
  const taken: Rect[] = dots.map(d => ({ x1: d.x - 6, y1: d.y - 6, x2: d.x + 6, y2: d.y + 6 }));
  const placed = new Map<Key, DotLabel>();
  // The names as drawn, and the lines, which stay off each other.
  const names: Rect[] = [], lines: { from: Spot; to: Spot }[] = [];
  const place = (d: LabelDot, r: Rect, at: DotLabel) => {
    taken.push(r); placed.set(d.key, at); names.push(nameRect(d.label, at));
    if (at.leader) lines.push({ from: d, to: at.leader });
  };
  const struck = (d: LabelDot, at: DotLabel) => {
    const own = nameRect(d.label, at), to = at.leader;
    return lines.some(l => lineHits(l.from, l.to, own) || (to && linesCross(offDot(l.from, l.to), l.to, offDot(d, to), to))) || (!!to && names.some(n => lineHits(d, to, n)));
  };
  for (const d of order) {
    const w = d.label.length * LABEL_CHAR_W;
    const sides = [
      { x: d.x + 9, y: d.y + 4, anchor: 'start' as const, r: { x1: d.x + 8, y1: d.y - LABEL_H / 2, x2: d.x + 9 + w, y2: d.y + LABEL_H / 2 } },
      { x: d.x - 9, y: d.y + 4, anchor: 'end' as const, r: { x1: d.x - 9 - w, y1: d.y - LABEL_H / 2, x2: d.x - 8, y2: d.y + LABEL_H / 2 } },
      { x: d.x, y: d.y - 10, anchor: 'middle' as const, r: { x1: d.x - w / 2, y1: d.y - 10 - LABEL_H + 3, x2: d.x + w / 2, y2: d.y - 7 } },
      { x: d.x, y: d.y + 19, anchor: 'middle' as const, r: { x1: d.x - w / 2, y1: d.y + 8, x2: d.x + w / 2, y2: d.y + 8 + LABEL_H } },
    ];
    const clear = (r: Rect) => r.x1 >= box.left && r.x2 <= box.right && r.y1 >= box.top && r.y2 <= box.bottom && !taken.some(t => hit(t, r));
    const ok = sides.find(s => clear(s.r) && !struck(d, s));
    if (ok) { place(d, ok.r, { x: ok.x, y: ok.y, anchor: ok.anchor }); continue; }
    // Further out, ring by ring in eight directions, the label's near end tied to the dot by a leader line.
    let far: { r: Rect; at: DotLabel } | null = null;
    for (let dist = 24; dist <= FAR_PX && !far; dist += 12 / finer) {
      for (let k = 0; k < 16 * finer && !far; k++) {
        const ux = Math.cos((k * Math.PI) / (8 * finer)), uy = Math.sin((k * Math.PI) / (8 * finer));
        const cx = d.x + ux * dist, cy = d.y + uy * dist * 0.6;
        const anchor = ux < 0 ? 'end' as const : 'start' as const;
        const r = anchor === 'start' ? { x1: cx, y1: cy - LABEL_H / 2, x2: cx + w, y2: cy + LABEL_H / 2 } : { x1: cx - w, y1: cy - LABEL_H / 2, x2: cx, y2: cy + LABEL_H / 2 };
        const leader = { x: cx, y: cy }, at = { x: anchor === 'start' ? cx + 2 : cx - 2, y: cy + 4, anchor, leader };
        if (clear(r) && !leaderCrosses(d, cx, cy) && !struck(d, at)) far = { r, at };
        if (far || finer === 1 || Math.abs(uy) < Math.abs(ux)) continue;
        const up = uy < 0;
        const m = { x1: cx - w / 2, x2: cx + w / 2, y1: up ? cy - LABEL_H : cy, y2: up ? cy : cy + LABEL_H };
        const over = { x: cx, y: up ? cy - 3 : cy + LABEL_H - 3, anchor: 'middle' as const, leader };
        if (clear(m) && !leaderCrosses(d, cx, cy) && !struck(d, over)) far = { r: m, at: over };
      }
    }
    if (far) place(d, far.r, far.at);
  }
  return placed;
}


/**
 * A scatter plot in the chart collection's look (CIV-1915, CIV-1173): faint gridlines, grey axis text at 12px, dots with a
 * halo on the panel colour. Each dot is focusable and says what it is on hover, focus or tap (the shared `useActivePart`
 * way: the others fade). The same figures are in a table for screen readers. Axis titles and number formats come from the caller.
 */
/**
 * CIV-5775 critic (a 390 px phone: "5,000" and "10,000 calls" overlapped): which x tick labels to draw, so none overlap. The
 * last (which may carry the axis's unit) is always drawn; going left, a label is drawn only where it clears the one after it.
 */
export function visibleXTicks(ticks: readonly { x: number; text: string; end: boolean }[]): boolean[] {
  const GAP = 8;
  const span = (t: { x: number; text: string; end: boolean }) => {
    const w = t.text.length * LABEL_CHAR_W;
    return t.end ? [t.x + END_DX - w, t.x + END_DX] : [t.x - w / 2, t.x + w / 2];
  };
  const keep = ticks.map(() => false);
  let leftEdge = Infinity;
  for (let i = ticks.length - 1; i >= 0; i--) {
    const [l, r] = span(ticks[i]);
    if (r + GAP <= leftEdge || i === ticks.length - 1) { keep[i] = true; leftEdge = l; }
  }
  return keep;
}

/** One-two-five steps across the powers of ten from `min` to `max` (a log axis's ticks). */
function logTicks(min: number, max: number): number[] {
  const out: number[] = [];
  for (let p = Math.floor(Math.log10(Math.max(min, 1))); p <= Math.ceil(Math.log10(Math.max(max, 1))); p++) for (const m of [1, 2, 5]) out.push(m * 10 ** p);
  const lo = [...out].reverse().find(t => t <= min) ?? out[0];
  const hi = out.find(t => t >= max) ?? out[out.length - 1];
  return out.filter(t => t >= lo && t <= hi);
}

/**
 * Where everything in a scatter plot goes at a width: the axes, each dot and (with labelDots) each dot's name. One function
 * for the chart and its tests, so the names are tested where they are drawn. `xLog`: the x axis on a log scale (CIV-4928:
 * the tools' calls run from a few hundred to a few thousand, which bunched the quiet tools on a linear axis).
 */
export function scatterLayout(points: readonly ScatterPoint[], { width, height, xMin, yMin, xLog = false, labelDots = false }: { width: number; height: number; xMin?: number; yMin?: number; xLog?: boolean; labelDots?: boolean }) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const xTicks = xLog ? logTicks(Math.min(...xs), Math.max(...xs)) : null;
  const xa = xTicks ? { min: xTicks[0], max: xTicks[xTicks.length - 1], ticks: xTicks } : niceAxis(xMin ?? Math.min(...xs), Math.max(...xs));
  const ya = niceAxis(yMin ?? Math.min(...ys), Math.max(...ys));
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const tx = (v: number) => (xLog ? Math.log10(Math.max(v, 1)) : v);
  const px = (v: number) => PAD.left + ((tx(v) - tx(xa.min)) / (tx(xa.max) - tx(xa.min) || 1)) * plotW;
  const py = (v: number) => PAD.top + (1 - (v - ya.min) / (ya.max - ya.min || 1)) * plotH;
  const labels = labelDots && width > 0
    ? placeDotLabels(points.map(p => ({ key: p.key, label: p.label, x: px(p.x), y: py(p.y) })), { left: PAD.left, right: PAD.left + plotW, top: PAD.top - 12, bottom: PAD.top + plotH })
    : null;
  return { xa, ya, plotW, plotH, px, py, labels };
}

/** CIV-4927: the popup's width, so it can open on the dot's left where the right side has no room. */
const POPUP_W = 224;
/** The wider one a short chart falls back to, so the same words take fewer lines. */
const POPUP_WIDE_W = 340;
/** How far the popup sits from the dot's centre, clear of the dot and its halo. */
const POPUP_GAP = 14;

/** The part of the page on screen, down the chart's own pixels. */
interface View { top: number; bottom: number }
const WHOLE_PAGE: View = { top: -Infinity, bottom: Infinity };
/** How far a popup held at the screen's edge stays from it. */
const VIEW_GAP = 4;

/** What of the page is on screen now, under the page's sticky header (its height is PageShell's --page-header-h). */
function viewOf(chart: HTMLElement): View {
  const { top } = chart.getBoundingClientRect();
  const header = parseFloat(getComputedStyle(chart).getPropertyValue('--page-header-h')) || 0;
  return { top: header - top, bottom: window.innerHeight - top };
}

type PlacedName = { x: number; y: number; anchor: 'start' | 'end' | 'middle' };
type Rect = { x1: number; x2: number; y1: number; y2: number };
const overlaps = (a: Rect, b: Rect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** A name's width letter by letter, on the wide side: by the average letter "demo" came out 6px short, under its popup (CIV-6679). */
const nameWidth = (label: string) => [...label].reduce((w, c) => w + (/[mwMW]/.test(c) ? 11 : /[A-Z]/.test(c) ? 9 : /[ijlftr ]/.test(c) ? 5 : 7.6), 0);

/** The room a dot's name takes, as drawn. */
export function nameRect(label: string, at: PlacedName): Rect {
  const w = nameWidth(label);
  const x1 = at.anchor === 'start' ? at.x : at.anchor === 'end' ? at.x - w : at.x - w / 2;
  return { x1, x2: x1 + w, y1: at.y - LABEL_H + 3, y2: at.y + 3 };
}

/**
 * Where a dot's popup opens (CIV-4927, CIV-6679, CIV-6747): inside the chart's width, off the dot, off the title and link above
 * the chart first, clear of the axis numbers second and of the names of the dots it is about third, and otherwise as near
 * the dot as it can be, beside it rather than over or under it. Where the chart has no such room it opens just under the axis. Above all it stays in `view`, the part of the page on screen, in the chart's own
 * pixels: near the top of a phone's screen a popup opening upwards lost its first lines (CIV-6752).
 */
export function popupPlace({ x, y, names, texts, width, height, view = WHOLE_PAGE }: { x: number; y: number; names: readonly Rect[]; texts: readonly (readonly string[])[]; width: number; height: number; view?: View }) {
  const axis = height - PAD.bottom;
  const dot = { x1: x - 7, x2: x + 7, y1: y - 7, y2: y + 7 };
  let best = { box: { x1: 0, x2: Math.min(POPUP_W, width), y1: y + POPUP_GAP, y2: y + POPUP_GAP }, cost: Infinity };
  // A wider popup is a shorter one: on a phone it fits over or under a dot where the usual one has no room.
  for (const w of new Set([Math.min(POPUP_W, width), Math.min(POPUP_WIDE_W, width)])) {
    const lines = (t: string) => Math.ceil((t.length * LABEL_CHAR_W) / (w - 24));
    // Its size, from its text: 16px lines, 8px between dots and around the text.
    const tall = 10 + texts.reduce((h, [who, says, note]) => h + 8 + 16 * (lines(`${who} ${says}`) + lines(note)), 0);
    const lefts = [x + POPUP_GAP, x - POPUP_GAP - w, Math.max(0, Math.min(x - w / 2, width - w)), ...names.flatMap(n => [n.x2 + 6, n.x1 - 6 - w]), 0, width - w];
    const tops = [y - tall / 2, axis - tall, 0, height, y + POPUP_GAP, y - POPUP_GAP - tall, ...names.flatMap(n => [n.y2 + 4, n.y1 - 4 - tall]), ...[view.top + VIEW_GAP, view.bottom - VIEW_GAP - tall].filter(Number.isFinite)];
    for (const x1 of lefts) for (const y1 of tops) {
      const box = { x1, x2: x1 + w, y1, y2: y1 + tall };
      if (x1 < 0 || box.x2 > width || overlaps(box, dot)) continue;
      const away = Math.hypot(Math.max(x1 - x, 0, x - box.x2), Math.max(y1 - y, 0, y - box.y2));
      const cut = Math.max(0, view.top - y1) + Math.max(0, box.y2 - view.bottom);
      const cost = (cut ? 100_000 + 100 * cut : 0) + (box.y2 > axis && y1 < height ? 10_000 + box.y2 - axis : 0) + (x1 < PAD.left ? 200 : 0) + 1000 * names.filter(n => overlaps(box, n)).length + (y1 < 0 ? 50_000 - y1 : y1 >= height ? 3000 : 0) + (w > POPUP_W ? 300 : 0) + away + (box.x1 >= x || box.x2 <= x ? 0 : 20);
      if (cost < best.cost) best = { box, cost };
    }
  }
  const { box } = best;
  // Tied by the edge nearest the dot, so a popup smaller than its estimate still sits beside it.
  const across = box.x2 <= x ? { right: width - box.x2 } : { left: box.x1 };
  const down = Math.abs((box.y1 + box.y2) / 2 - y) < 0.01 ? { top: y, transform: 'translateY(-50%)' } : box.y2 <= y || box.y2 === axis ? { bottom: height - box.y2 } : { top: box.y1 };
  return { box, maxWidth: box.x2 - box.x1, ...across, ...down };
}

/** The popup level with its dot, on the side away from its name (CIV-4927). The MCP charts keep this until CIV-6955. */
function besideDot(x: number, y: number, anchor: PlacedName['anchor'] | undefined, width: number) {
  const roomRight = x + POPUP_GAP + POPUP_W <= width, roomLeft = x - POPUP_GAP - POPUP_W >= 0;
  const left = anchor === 'end' ? !roomRight : roomLeft || !roomRight;
  // A name above the dot ('middle'): the popup opens below the dot instead of level with it.
  return { maxWidth: POPUP_W, ...(anchor === 'middle' ? { top: y + POPUP_GAP / 2 } : { top: y, transform: 'translateY(-50%)' }), ...(left ? { right: width - x + POPUP_GAP } : { left: x + POPUP_GAP }) };
}

export default function ScatterPlot({ points, label, xTitle, yTitle, formatX, formatY, formatXEnd, height = 280, xMin, yMin, labelDots = false, xLog = false, fitPopup = false }: {
  points: readonly ScatterPoint[];
  /** What the chart shows, as its accessible name and the table's caption. */
  label: string;
  xTitle: string;
  yTitle: string;
  formatX: (value: number) => string;
  formatY: (value: number) => string;
  /**
   * CIV-4927 (Ryan: "having calls there is odd why not have it beside one of th enumbers"): the last x tick's text, with
   * the unit beside the number ("5,000 calls"); the x title is then not drawn under the axis (it still names the table column).
   */
  formatXEnd?: (value: number) => string;
  height?: number;
  /** Axis starts, when not the data's own minimum (0 for shares). */
  xMin?: number;
  yMin?: number;
  /** CIV-4928: name each dot beside it where there's room (a few dots; the hover line still names every one). */
  labelDots?: boolean;
  /** The x axis on a log scale. */
  xLog?: boolean;
  /** The popup finds room off the title, the axis numbers and the names, and names dots lying together (CIV-6679). */
  fitPopup?: boolean;
}) {
  const tableId = useId();
  const part = useActivePart();
  const [ref, width] = useElementWidth();
  const [view, setView] = useState(WHOLE_PAGE);
  const look = (e: { currentTarget: HTMLElement }) => setView(viewOf(e.currentTarget));
  const { xa, ya, plotW, px, py, labels: placed } = useMemo(() => scatterLayout(points, { width, height, xMin, yMin, xLog, labelDots }), [points, width, height, xMin, yMin, xLog, labelDots]);
  const shown = points.find(p => p.key === part.active);
  const labels = placed;
  return (
    <figure className="m-0">
      <div ref={ref} role="group" aria-label={label} aria-describedby={tableId} onMouseLeave={part.clear} onMouseOver={look} onFocus={look} onClick={look} className={`relative ${CURSOR_ARROW} select-none`}>
        {width > 0 && points.length > 0 && (
          <svg width={width} height={height} className="block overflow-visible">
            {ya.ticks.map(t => (
              <g key={`y${t}`} aria-hidden="true">
                <line x1={PAD.left} x2={PAD.left + plotW} y1={py(t)} y2={py(t)} stroke="var(--border-primary)" strokeWidth={1} opacity={0.7} />
                <text x={PAD.left - 6} y={py(t) + 4} textAnchor="end" className={CHART_LABEL} fill="var(--text-dim)">{formatY(t)}</text>
              </g>
            ))}
            {(() => {
              const xTicks = xa.ticks.map((t, i) => {
                const end = !!formatXEnd && i === xa.ticks.length - 1;
                return { t, x: px(t), end, text: end && formatXEnd ? formatXEnd(t) : formatX(t) };
              });
              const shownTicks = visibleXTicks(xTicks);
              return xTicks.map(({ t, x, end, text }, i) => shownTicks[i] && (
                <text key={`x${t}`} x={x} y={height - 16} textAnchor={end ? 'end' : 'middle'} dx={end ? END_DX : 0} className={CHART_LABEL} fill="var(--text-dim)" aria-hidden="true">{text}</text>
              ));
            })()}
            {!formatXEnd && <text x={PAD.left + plotW / 2} y={height - 2} textAnchor="middle" className={CHART_LABEL} fill="var(--text-dim)" aria-hidden="true">{xTitle}</text>}
            <text x={0} y={10} className={CHART_LABEL} fill="var(--text-dim)" aria-hidden="true">{yTitle}</text>
            {labels && points.map(p => {
              const at = labels.get(p.key);
              if (!at) return null;
              const op = part.faded(p.key) ? FADED_OPACITY : 1;
              return (
                <g key={`l${p.key}`} opacity={op} aria-hidden="true">
                  {at.leader && <line x1={px(p.x)} y1={py(p.y)} x2={at.leader.x} y2={at.leader.y} stroke="var(--text-dim)" strokeWidth={1} />}
                  <text x={at.x} y={at.y} textAnchor={at.anchor} className={CHART_LABEL} fill="var(--text-dim)">{p.label}</text>
                </g>
              );
            })}
            {points.map(p => (
              <circle
                key={p.key} cx={px(p.x)} cy={py(p.y)} r={5} tabIndex={0} role="img" aria-label={`${p.label}: ${p.sentence}${p.note ? ` ${p.note}` : ''}`}
                fill="var(--text-primary)" stroke="var(--bg-panel)" strokeWidth={1.5}
                opacity={part.faded(p.key) ? FADED_OPACITY : 1} className="transition-opacity [&:focus:not(:focus-visible)]:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                {...part.partEvents(p.key)}
                // CIV-6752: a tap always opens the dot's popup and a tap elsewhere closes it. On a phone, a tap on one of two
                // close dots can land on the other, so a second tap closing it left that dot showing nothing.
                onClick={part.partEvents(p.key).onMouseEnter}
              />
            ))}
          </svg>
        )}
        {width === 0 && <div style={{ height }} />}
        {/* CIV-4927 (Ryan: "why not make this a popup beside the dot instead of here"): the dot's line opens beside it, on the
            same Panel the map's floating cards use (ContextPopup). Ryan, on the first version: "it shows me th eI pointer here",
            and it sat on the dot's name: it opens on the side away from the name (the left where the right has no room), never
            takes the pointer, and the chart's text never shows a text cursor. */}
        {shown && width > 0 && (() => {
          const x = px(shown.x), y = py(shown.y);
          const here = fitPopup ? [shown, ...points.filter(p => p.key !== shown.key && Math.hypot(px(p.x) - x, py(p.y) - y) < OVERLAP_PX)] : [shown];
          // CIV-6752: dots lying together are each named with their figures, but only the picked one keeps its longer note. With
          // every note the popup ran off the top of a phone's screen.
          const noteOf = (p: ScatterPoint) => (p.key === shown.key ? p.note : undefined);
          const names = here.flatMap(p => { const at = labels?.get(p.key); return at ? [nameRect(p.label, at)] : []; });
          const place = fitPopup
            ? popupPlace({ x, y, names, texts: here.map(p => [p.label, p.sentence, noteOf(p) ?? '']), width, height, view })
            : besideDot(x, y, labels?.get(shown.key)?.anchor, width);
          return (
            <Panel role="status" aria-hidden="true" data-testid="scatter-popup" className={`absolute ${Z_PANEL} pointer-events-none select-none ${CURSOR_ARROW} px-3 py-2 ${CHART_TEXT}`}
              style={{ width: 'max-content', ...place }}>
              {here.map((p, i) => (
                // Without fitPopup the name keeps its own line, as each part is then the panel's own child ('contents').
                <div key={p.key} className={fitPopup ? (i ? 'mt-2' : undefined) : 'contents'}>
                  <span className={CHART_COUNT}>{p.label}</span> {p.sentence}
                  {noteOf(p) && <span className="mt-1 block text-[var(--text-muted)]">{noteOf(p)}</span>}
                </div>
              ))}
            </Panel>
          );
        })()}
      </div>
      <div id={tableId} className="sr-only">
        <DataTable
          caption={label}
          rows={[...points]}
          rowKey={p => p.key}
          columns={[
            { key: 'label', header: '', rowHeader: true, className: 'font-normal', cell: p => p.label },
            { key: 'x', header: xTitle, cell: p => formatX(p.x) },
            { key: 'y', header: yTitle, cell: p => formatY(p.y) },
          ]}
        />
      </div>
    </figure>
  );
}
