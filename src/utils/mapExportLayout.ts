/**
 * CIV-4271: the map image's layout, split out of mapExport.ts (which re-exports what callers use): image sizes, poster
 * measurements, text fitting and wrapping, and the plan and layout the drawing code follows. No canvas drawing here.
 */
import { BASEMAP_ATTRIBUTION } from '../lib/basemap';
import { DEFAULT_EXPORT_TITLE } from '../../shared/noticeCopy';

export const MAP_EXPORT_SIZES = [
  { id: 'social', label: 'Social', width: 1200, height: 630 },
  { id: 'standard', label: 'Standard', width: 1600, height: 900 },
  { id: 'high', label: 'High resolution', width: 2400, height: 1350 },
] as const;

export type MapExportSizeId = typeof MAP_EXPORT_SIZES[number]['id'];
export type MapExportSize = typeof MAP_EXPORT_SIZES[number];

export const DEFAULT_MAP_EXPORT_SIZE = MAP_EXPORT_SIZES[1];
// Backwards-compatible aliases for the standard export size.
export const MAP_EXPORT_WIDTH = DEFAULT_MAP_EXPORT_SIZE.width;
export const MAP_EXPORT_HEIGHT = DEFAULT_MAP_EXPORT_SIZE.height;

export interface MapExportKeyEntry {
  color: string;
  label: string;
  /** Set for a line the map draws faded: its own opacity. */
  opacity?: number;
}

/** The selected route, shown beside the heading with its own line colour. */
export interface MapExportRoute {
  label: string;
  color: string;
}

/** What the image says about the view. Every field comes from the map's own state. */
export interface MapExportText {
  /** Large heading, usually the place in view (e.g. "Toronto"). */
  title: string;
  /** Small label above the heading, e.g. "Transit frequency". */
  eyebrow?: string | null;
  /** Smaller lines under the heading: the filter in plain words. */
  lines?: string[];
  /** Selected route, when one is drawn in the view. */
  route?: MapExportRoute | null;
  /** Colour key, only the colours actually drawn on the map. */
  key?: MapExportKeyEntry[];
  /** Small heading before the key, e.g. "Base fare". */
  keyTitle?: string;
  /** Citation line: data source, feed date and site. Wraps between parts, never cut short. */
  citation?: string | null;
  /** CIV-4490: the agencies' required credits, under the citation; wraps between credits, never cut short. */
  credits?: string | null;
}

export const MAP_EXPORT_BRAND = 'Explore the map at transitatlas.fyi';
export const MAP_EXPORT_CREDIT = BASEMAP_ATTRIBUTION;

export const FONT = 'Inter, ui-sans-serif, system-ui, sans-serif';

/**
 * Poster measurements in layout units. Landscape units are pixels of the standard 1600px
 * image; portrait units are pixels of a 666px-wide phone image. Everything scales together.
 */
export interface PosterMetrics {
  baseWidth: number;
  margin: number;
  top: number;
  eyebrow: { size: number; row: number };
  title: { size: number; row: number };
  line: { size: number; row: number };
  route: { size: number; row: number; gap: number; swatch: [number, number] };
  headerPad: number;
  footerGap: number;
  /** The colour key's pill (CIV-4910): `height` of the pill, `pad` either side of each colour's words, `end` at the pill's two ends. */
  key: { size: number; row: number; height: number; pad: number; end: number };
  brand: { size: number; row: number };
  source: { size: number; row: number };
  credit: { size: number; row: number };
  footerPad: number;
  radius: number;
}

const LANDSCAPE: PosterMetrics = {
  baseWidth: 1600,
  margin: 56,
  top: 48,
  eyebrow: { size: 15, row: 32 },
  title: { size: 60, row: 66 },
  line: { size: 20, row: 28 },
  route: { size: 18, row: 34, gap: 10, swatch: [30, 7] },
  headerPad: 32,
  footerGap: 20,
  key: { size: 15, row: 36, height: 28, pad: 10, end: 14 },
  brand: { size: 16, row: 0 },
  source: { size: 12, row: 20 },
  credit: { size: 11, row: 20 },
  footerPad: 22,
  radius: 12,
};

const PORTRAIT: PosterMetrics = {
  baseWidth: 666,
  margin: 30,
  top: 24,
  eyebrow: { size: 14, row: 28 },
  title: { size: 44, row: 52 },
  line: { size: 16, row: 22 },
  route: { size: 15, row: 30, gap: 14, swatch: [28, 7] },
  headerPad: 18,
  footerGap: 18,
  key: { size: 13, row: 32, height: 24, pad: 9, end: 12 },
  brand: { size: 13, row: 20 },
  source: { size: 12, row: 19 },
  credit: { size: 10.5, row: 19 },
  footerPad: 26,
  radius: 12,
};

export const font = (weight: number, px: number) => `${weight} ${px}px ${FONT}`;
export const EYEBROW_WEIGHT = 600;
export const TITLE_WEIGHT = 800;
export const LINE_WEIGHT = 500;
export const ROUTE_WEIGHT = 700;
export const KEY_WEIGHT = 600;
export const BRAND_WEIGHT = 700;
export const SOURCE_WEIGHT = 600;
export const CREDIT_WEIGHT = 500;

export type Measure = (text: string, weight: number, px: number) => number;

/** Text measurer from a canvas, or a rough estimate when no canvas exists (tests, server). */
export function measurerFor(context?: CanvasRenderingContext2D | null): Measure {
  const ctx = context ?? (typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null);
  if (!ctx) return (text, _weight, px) => text.length * px * 0.55;
  return (text, weight, px) => {
    ctx.font = font(weight, px);
    return ctx.measureText(text).width;
  };
}

export function fitText(measure: (text: string) => number, text: string, maxWidth: number): string {
  if (measure(text) <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && measure(`${result}…`) > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

/**
 * Wrap a description line to the image width without dropping any words: break between
 * " · " parts first, then between words. Never shortens with an ellipsis, so a filter is
 * never shown half-cut.
 */
export function wrapExportLine(measure: (text: string) => number, text: string, maxWidth: number): string[] {
  if (measure(text) <= maxWidth) return [text];
  const out: string[] = [];
  let current = '';
  const push = (piece: string, joiner: string) => {
    const candidate = current ? `${current}${joiner}${piece}` : piece;
    if (!current || measure(candidate) <= maxWidth) {
      current = candidate;
    } else {
      out.push(current);
      current = piece;
    }
  };
  for (const part of text.split(' · ')) {
    if (measure(part) <= maxWidth) {
      push(part, ' · ');
      continue;
    }
    // One part is wider than the image on its own: wrap it by words.
    for (const [index, word] of part.split(' ').entries()) push(word, index === 0 ? ' · ' : ' ');
  }
  if (current) out.push(current);
  return out;
}

export interface KeyCell {
  /** Offset from the row start, in layout units. */
  x: number;
  width: number;
  /** Where its words start, from x. */
  textX: number;
  label: string;
  /** Missing for the key's title cell. */
  color?: string;
  opacity?: number;
}

/** Text placed in layout units; the same plan serves every export size of one shape. */
export interface MapExportPlan {
  metrics: PosterMetrics;
  portrait: boolean;
  eyebrow: { text: string; y: number } | null;
  title: { text: string; y: number };
  lines: { text: string; y: number }[];
  route: { label: string; color: string; y: number; beside: boolean } | null;
  headerHeight: number;
  keyRows: { cells: KeyCell[]; y: number }[];
  brand: { text: string; y: number };
  source: { text: string; y: number }[];
  credits: { text: string; y: number }[];
  credit: { text: string; y: number };
  footerHeight: number;
}

/** CIV-5046: rows stacked down the image: each row's middle, and the next row starts below it. */
function rowStack(start: number) {
  let at = start;
  return {
    place: (row: number) => { const middle = at + row / 2; at += row; return middle; },
    skip: (gap: number) => { at += gap; },
    end: () => at,
  };
}

export function planMapExport(text: MapExportText, portrait: boolean, measure: Measure): MapExportPlan {
  const m = portrait ? PORTRAIT : LANDSCAPE;
  const textWidth = m.baseWidth - m.margin * 2;
  const routeWidth = (label: string) => m.route.swatch[0] + m.route.gap + measure(label, ROUTE_WEIGHT, m.route.size);
  const titleWidth = (value: string) => measure(value, TITLE_WEIGHT, m.title.size);

  const rawTitle = text.title.trim() || DEFAULT_EXPORT_TITLE;
  let route: MapExportPlan['route'] = null;
  let titleMax = textWidth;
  if (text.route?.label) {
    const label = fitText(value => routeWidth(value), text.route.label, textWidth);
    // Landscape puts the route beside the heading when both fit; otherwise it gets its own row.
    const beside = !portrait && titleWidth(rawTitle) + 40 + routeWidth(label) <= textWidth;
    if (beside) titleMax = textWidth - routeWidth(label) - 40;
    route = { label, color: text.route.color, y: 0, beside };
  }

  const header = rowStack(m.top);
  let eyebrow: MapExportPlan['eyebrow'] = null;
  const eyebrowText = text.eyebrow?.trim();
  if (eyebrowText) {
    eyebrow = { text: fitText(value => measure(value, EYEBROW_WEIGHT, m.eyebrow.size), eyebrowText, textWidth), y: header.place(m.eyebrow.row) };
  }
  const title = { text: fitText(titleWidth, rawTitle, titleMax), y: header.place(m.title.row) };
  if (route?.beside) route.y = title.y;

  const lines = (text.lines ?? [])
    .flatMap(line => wrapExportLine(value => measure(value, LINE_WEIGHT, m.line.size), line, textWidth))
    .map(line => ({ text: line, y: header.place(m.line.row) }));
  if (route && !route.beside) {
    header.skip(m.route.gap);
    route.y = header.place(m.route.row);
  }
  const headerHeight = header.end() + m.headerPad;

  // Footer, measured from the map's bottom edge.
  const brandText = MAP_EXPORT_BRAND;
  const brandWidth = measure(brandText, BRAND_WEIGHT, m.brand.size);
  const keyWidth = portrait ? textWidth : textWidth - brandWidth - 40;
  const cells: Array<{ width: number; label: string; color?: string; opacity?: number }> = [];
  const key = text.key ?? [];
  if (key.length > 0 && text.keyTitle) cells.push({ width: m.key.pad * 2 + measure(text.keyTitle, KEY_WEIGHT, m.key.size), label: text.keyTitle });
  for (const entry of key) {
    cells.push({ width: m.key.pad * 2 + measure(entry.label, KEY_WEIGHT, m.key.size), label: entry.label, color: entry.color, opacity: entry.opacity });
  }
  const rows: KeyCell[][] = [];
  let x = 0;
  for (const cell of cells) {
    // Each row is one pill, its two ends a little wider so the words clear the curve.
    const extra = m.key.end - m.key.pad;
    const starts = rows.length === 0 || x + cell.width + extra > keyWidth;
    if (starts) {
      rows.push([]);
      x = 0;
    }
    const width = cell.width + (starts ? extra : 0);
    rows[rows.length - 1].push({ x, width, textX: starts ? m.key.end : m.key.pad, label: cell.label, color: cell.color, opacity: cell.opacity });
    x += width;
  }
  for (const row of rows) row[row.length - 1].width += m.key.end - m.key.pad;

  const footer = rowStack(m.footerGap);
  const keyRows = rows.map(cellsInRow => ({ cells: cellsInRow, y: footer.place(m.key.row) }));
  let brand: MapExportPlan['brand'];
  if (portrait) {
    brand = { text: brandText, y: footer.place(m.brand.row) };
  } else {
    // Landscape: the brand sits at the right end of the first key row.
    if (keyRows.length === 0) footer.skip(m.key.row);
    brand = { text: brandText, y: m.footerGap + m.key.row / 2 };
  }
  // Citation sits just above the tile credit, in the same corner.
  const placeSourceLines = (value: string | null | undefined) => {
    const trimmed = value?.trim();
    return trimmed
      ? wrapExportLine(line => measure(line, SOURCE_WEIGHT, m.source.size), trimmed, textWidth).map(line => ({ text: line, y: footer.place(m.source.row) }))
      : [];
  };
  const source = placeSourceLines(text.citation);
  // CIV-4490: the agencies' required credits, in the citation's size, under it.
  const credits = placeSourceLines(text.credits);
  const credit = { text: MAP_EXPORT_CREDIT, y: footer.place(m.credit.row) };
  const footerHeight = footer.end() + m.footerPad;

  return { metrics: m, portrait, eyebrow, title, lines, route, headerHeight, keyRows, brand, source, credits, credit, footerHeight };
}

export interface MapExportLayout {
  width: number;
  height: number;
  /** Pixels per layout unit (see PosterMetrics). */
  scale: number;
  headerHeight: number;
  footerHeight: number;
  /** Portrait exports stack the footer (key, link, credit) on separate rows. */
  stackedFooter: boolean;
  /** Part of the source canvas that is drawn (in source pixels). */
  sourceRect: { x: number; y: number; width: number; height: number };
  /** Where that part lands in the export (in export pixels). */
  mapRect: { x: number; y: number; width: number; height: number };
}

export function layoutFromPlan(plan: MapExportPlan, sourceWidth: number, sourceHeight: number, size: MapExportSize): MapExportLayout {
  const m = plan.metrics;
  if (!plan.portrait) {
    const scale = size.width / m.baseWidth;
    const headerHeight = Math.round(plan.headerHeight * scale);
    const footerHeight = Math.round(plan.footerHeight * scale);
    const margin = Math.round(m.margin * scale);
    const mapRect = { x: margin, y: headerHeight, width: size.width - margin * 2, height: size.height - headerHeight - footerHeight };
    const sourceRatio = sourceWidth / sourceHeight;
    const targetRatio = mapRect.width / mapRect.height;
    const sourceRect = { x: 0, y: 0, width: sourceWidth, height: sourceHeight };
    if (sourceRatio > targetRatio) {
      sourceRect.width = sourceHeight * targetRatio;
      sourceRect.x = (sourceWidth - sourceRect.width) / 2;
    } else {
      sourceRect.height = sourceWidth / targetRatio;
      sourceRect.y = (sourceHeight - sourceRect.height) / 2;
    }
    return { width: size.width, height: size.height, scale, headerHeight, footerHeight, stackedFooter: false, sourceRect, mapRect };
  }

  // Portrait: keep the screen's own shape (nothing cropped), make the preset's long edge the
  // image height, and never draw the map larger than the screen's real pixels.
  const mapUnits = m.baseWidth - m.margin * 2;
  const ratio = sourceHeight / sourceWidth;
  const heightUnits = plan.headerHeight + plan.footerHeight + mapUnits * ratio;
  const scale = Math.min(sourceWidth / mapUnits, size.width / heightUnits);
  const margin = Math.round(m.margin * scale);
  const mapWidth = Math.round(mapUnits * scale);
  const mapHeight = Math.round(mapWidth * ratio);
  const headerHeight = Math.round(plan.headerHeight * scale);
  const footerHeight = Math.round(plan.footerHeight * scale);
  return {
    width: mapWidth + margin * 2,
    height: headerHeight + mapHeight + footerHeight,
    scale,
    headerHeight,
    footerHeight,
    stackedFooter: true,
    sourceRect: { x: 0, y: 0, width: sourceWidth, height: sourceHeight },
    mapRect: { x: margin, y: headerHeight, width: mapWidth, height: mapHeight },
  };
}

/**
 * Work out the export image size and how the map is placed in it.
 *
 * Landscape screens keep the fixed preset size (a light centre crop to the map frame's
 * shape). Portrait screens (phones) keep the screen's own shape instead: the whole visible
 * map is used, nothing is cropped, and it is never drawn larger than the screen's real
 * pixels, so it is never stretched or blurred. The header and footer grow to fit `text`.
 */
export function getMapExportLayout(
  sourceWidth: number,
  sourceHeight: number,
  size: MapExportSize = DEFAULT_MAP_EXPORT_SIZE,
  text: MapExportText = { title: '' },
  context?: CanvasRenderingContext2D | null,
): MapExportLayout {
  const plan = planMapExport(text, sourceWidth < sourceHeight, measurerFor(context));
  return layoutFromPlan(plan, sourceWidth, sourceHeight, size);
}
