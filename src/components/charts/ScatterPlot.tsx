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
 * short leader line from the dot, so each name points to its own dot. The lines are straight unless a line with one bend
 * names more dots. CIV-6974: no line passes through another dot's name, as
 * if to strike it out, or over another line. A dot with no clear spot left takes the one that moves the fewest names already
 * placed, and those look again; a dot whose name still fits nowhere stays unnamed, and its pop-up names it.
 */
export function placeDotLabels(dots: readonly LabelDot[], box: LabelBox): Map<Key, DotLabel> {
  const straight = placeNames(dots, new Map(dots.map(d => [d.key, spotsFor(d, dots, box, false)])));
  if (straight.size === dots.length || straight.size < dots.length * MOSTLY_NAMED) return straight;
  const bent = placeNames(dots, new Map(dots.map(d => [d.key, spotsFor(d, dots, box, true)])));
  return bent.size > straight.size ? bent : straight;
}

function placeNames(dots: readonly LabelDot[], spots: ReadonlyMap<Key, readonly NameSpot[]>): Map<Key, DotLabel> {
  const placed = new Map<Key, NameSpot>();
  const inWay = (s: NameSpot) => [...placed.values()].filter(o => o.dot.key !== s.dot.key && clash(s, o));
  const firstClear = (d: LabelDot) => spots.get(d.key)!.find(s => ![...placed.values()].some(o => o.dot.key !== d.key && clash(s, o)));
  let waiting: LabelDot[] = [];
  for (const d of dots) {
    const s = firstClear(d);
    if (s) placed.set(d.key, s); else waiting.push(d);
  }
  let best = new Map(placed);
  if (best.size >= dots.length * MOSTLY_NAMED) {
    // Each time a name is moved it gets harder to move, so two dots never trade one spot for ever.
    const moved = new Map<Key, number>();
    waiting = waiting.filter(d => spots.get(d.key)!.length);
    for (let i = 0; i < MOVES && waiting.length; i++) {
      const d = waiting.shift()!;
      const others = [...placed.values()].map(o => ({ o, cost: 1 + (moved.get(o.dot.key) ?? 0) }));
      let pick = spots.get(d.key)![0], least = Infinity;
      const list = spots.get(d.key)!, start = i * 37 % list.length;
      for (let k = 0; k < list.length && least; k++) {
        const s = list[(start + k) % list.length];
        let cost = 0;
        for (const { o, cost: c } of others) if (cost < least && clash(s, o)) cost += c;
        if (cost < least) { pick = s; least = cost; }
      }
      for (const o of inWay(pick)) { placed.delete(o.dot.key); moved.set(o.dot.key, (moved.get(o.dot.key) ?? 0) + 1); waiting.push(o.dot); }
      placed.set(d.key, pick);
      if (placed.size > best.size) best = new Map(placed);
    }
    // Names go back to the nearest spot that is clear now.
    placed.clear();
    for (const [k, s] of best) placed.set(k, s);
    for (let i = 0; i < 3; i++) for (const d of dots) { const s = firstClear(d); if (s) placed.set(d.key, s); }
    best = placed;
  }
  return new Map([...best].map(([k, s]) => [k, s.at]));
}

type Spot = { x: number; y: number };
/** `leader`: where the line from the dot ends, at the name; `bend`: where it turns on the way. */
type DotLabel = PlacedName & { leader?: Spot; bend?: Spot };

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

/** How far the point `p` is from the straight line from `a` to `b`. */
function offLine(p: Spot, a: Spot, b: Spot) {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Whether two lines cross, or run so close they read as one. */
const linesTouch = (a: Spot, b: Spot, c: Spot, d: Spot) =>
  linesCross(a, b, c, d) || Math.min(offLine(a, c, d), offLine(b, c, d), offLine(c, a, b), offLine(d, a, b)) < LINE_GAP;

/** Where the line from the dot `from` to `to` leaves the dot: lines from two dots that sit on each other may cross under them. */
function offDot(from: Spot, to: Spot): Spot {
  const t = Math.min(1, OVERLAP_PX / (Math.hypot(to.x - from.x, to.y - from.y) || 1));
  return { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
}

/** How many names may be placed again to name every dot. */
const MOVES = 150;
/** How far apart two dots' lines stay. */
const LINE_GAP = 4;
/** How far from its dot a name may sit. */
const FAR_PX = 160;
/** Under this share named on the first try, the chart is too full to name every dot, so no name is moved. */
const MOSTLY_NAMED = 0.3;
interface LabelDot { key: Key; label: string; x: number; y: number }
interface LabelBox { left: number; right: number; top: number; bottom: number }
/** A spot for a dot's name: the room it needs, the room as drawn, where the text and its line go, and the line's straight parts. */
interface NameSpot { dot: LabelDot; r: Rect; drawn: Rect; at: DotLabel; legs: [Spot, Spot][]; /** The box around it all. */ reach: Rect }

/** Whether two dots' names can't both be drawn there: the names touch, or a line passes through the other's name or line. */
function clash(a: NameSpot, b: NameSpot) {
  if (!overlaps(a.reach, b.reach)) return false;
  if (overlaps(a.r, b.r)) return true;
  return a.legs.some(l => lineHits(...l, b.drawn)) || b.legs.some(l => lineHits(...l, a.drawn)) || a.legs.some(l => b.legs.some(m => linesTouch(...l, ...m)));
}

/** Every spot a dot's name could take, clear of the dots and the plot's edges, the nearest first: beside the dot, then ring by
 *  ring in 32 directions, its near end or its middle tied to the dot by a leader line; `bent` adds lines that turn once, to run
 *  level into the name. */
function spotsFor(d: LabelDot, dots: readonly LabelDot[], box: LabelBox, bent: boolean): NameSpot[] {
  const w = d.label.length * LABEL_CHAR_W;
  const taken: Rect[] = dots.map(o => ({ x1: o.x - 6, y1: o.y - 6, x2: o.x + 6, y2: o.y + 6 }));
  const clear = (r: Rect) => r.x1 >= box.left && r.x2 <= box.right && r.y1 >= box.top && r.y2 <= box.bottom && !taken.some(t => overlaps(t, r));
  // A leader line may not pass another dot (it would look like that dot's name). A dot sitting on this one can't be avoided by
  // any line, so it doesn't count (CIV-6679: both went unnamed).
  const others = dots.filter(o => o.key !== d.key && Math.hypot(o.x - d.x, o.y - d.y) >= OVERLAP_PX);
  const passesDot = (from: Spot, to: Spot) => {
    const dx = to.x - from.x, dy = to.y - from.y, len2 = dx * dx + dy * dy || 1;
    return others.some(o => {
      const t = Math.max(0, Math.min(1, ((o.x - from.x) * dx + (o.y - from.y) * dy) / len2));
      return Math.hypot(o.x - (from.x + t * dx), o.y - (from.y + t * dy)) < 8;
    });
  };
  const out: NameSpot[] = [];
  const add = (r: Rect, at: DotLabel) => {
    if (!clear(r)) return;
    const end = at.leader, turn = at.bend ?? end;
    const legs: [Spot, Spot][] = !end || !turn ? [] : [[offDot(d, turn), turn], ...(at.bend ? [[at.bend, end] as [Spot, Spot]] : [])];
    const drawn = nameRect(d.label, at), ends = legs.flat();
    const reach = { x1: Math.min(r.x1, drawn.x1, ...ends.map(e => e.x)), x2: Math.max(r.x2, drawn.x2, ...ends.map(e => e.x)), y1: Math.min(r.y1, drawn.y1, ...ends.map(e => e.y)), y2: Math.max(r.y2, drawn.y2, ...ends.map(e => e.y)) };
    out.push({ dot: d, r, drawn, at, legs, reach });
  };
  add({ x1: d.x + 8, y1: d.y - LABEL_H / 2, x2: d.x + 9 + w, y2: d.y + LABEL_H / 2 }, { x: d.x + 9, y: d.y + 4, anchor: 'start' });
  add({ x1: d.x - 9 - w, y1: d.y - LABEL_H / 2, x2: d.x - 8, y2: d.y + LABEL_H / 2 }, { x: d.x - 9, y: d.y + 4, anchor: 'end' });
  add({ x1: d.x - w / 2, y1: d.y - 10 - LABEL_H + 3, x2: d.x + w / 2, y2: d.y - 7 }, { x: d.x, y: d.y - 10, anchor: 'middle' });
  add({ x1: d.x - w / 2, y1: d.y + 8, x2: d.x + w / 2, y2: d.y + 8 + LABEL_H }, { x: d.x, y: d.y + 19, anchor: 'middle' });
  for (let dist = 24; dist <= FAR_PX; dist += 6) for (let k = 0; k < 32; k++) {
    const ux = Math.cos((k * Math.PI) / 16), uy = Math.sin((k * Math.PI) / 16);
    const leader = { x: d.x + ux * dist, y: d.y + uy * dist * 0.6 }, { x, y } = leader;
    if (passesDot(d, leader)) continue;
    if (ux < 0) add({ x1: x - w, y1: y - LABEL_H / 2, x2: x, y2: y + LABEL_H / 2 }, { x: x - 2, y: y + 4, anchor: 'end', leader });
    else add({ x1: x, y1: y - LABEL_H / 2, x2: x + w, y2: y + LABEL_H / 2 }, { x: x + 2, y: y + 4, anchor: 'start', leader });
    if (Math.abs(uy) < Math.abs(ux)) continue;
    const up = uy < 0;
    add({ x1: x - w / 2, x2: x + w / 2, y1: up ? y - LABEL_H : y, y2: up ? y : y + LABEL_H }, { x, y: up ? y - 3 : y + LABEL_H - 3, anchor: 'middle', leader });
  }
  if (!bent) return out;
  const straight = out.splice(0);
  for (let dist = 14; dist <= 110; dist += 8) for (let k = 0; k < 32; k++) {
    const bend = { x: d.x + Math.cos((k * Math.PI) / 16) * dist, y: d.y + Math.sin((k * Math.PI) / 16) * dist };
    if (bend.x < box.left || bend.x > box.right || bend.y < box.top || bend.y > box.bottom || passesDot(d, bend)) continue;
    for (const run of [10, 25, 45, 70, 100, 140]) {
      const way = bend.x < d.x - 1 ? -1 : 1;
      const leader = { x: bend.x + way * run, y: bend.y }, { x, y } = leader;
      if (passesDot(bend, leader)) continue;
      add({ x1: way > 0 ? x : x - w, y1: y - LABEL_H / 2, x2: way > 0 ? x + w : x, y2: y + LABEL_H / 2 }, { x: x + 2 * way, y: y + 4, anchor: way > 0 ? 'start' : 'end', leader, bend });
    }
  }
  const long = (s: NameSpot) => s.legs.reduce((sum, [from, to]) => sum + Math.hypot(to.x - from.x, to.y - from.y), 0);
  return [...straight, ...out.sort((a, b) => long(a) - long(b))];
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
                  {at.leader && <polyline points={[{ x: px(p.x), y: py(p.y) }, ...(at.bend ? [at.bend] : []), at.leader].map(s => `${s.x},${s.y}`).join(' ')} fill="none" stroke="var(--text-dim)" strokeWidth={1} />}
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
