import { FEATURES } from '../../shared/config';
import { readableTextOn, readableTextOnFaded } from '../../shared/colors';
import { withShareTags, SHARE_UTM_MEDIUM_IMAGE } from '../lib/analytics';
import { slugifyForFilename } from './mapExportDetails';
import { DEFAULT_EXPORT_TITLE, MAP_EXPORT_BLOCKED_MESSAGES, ATLAS_BYLINE } from '../../shared/noticeCopy';

import {
  DEFAULT_MAP_EXPORT_SIZE, type MapExportSize, type MapExportText,
  BRAND_WEIGHT, CREDIT_WEIGHT, EYEBROW_WEIGHT, KEY_WEIGHT, LINE_WEIGHT, ROUTE_WEIGHT, SOURCE_WEIGHT, TITLE_WEIGHT,
  fitText, font, layoutFromPlan, measurerFor, planMapExport,
} from './mapExportLayout';
// CIV-4271: the layout lives in mapExportLayout.ts; callers keep importing it from here.
export {
  MAP_EXPORT_SIZES, type MapExportSizeId, DEFAULT_MAP_EXPORT_SIZE, MAP_EXPORT_WIDTH, MAP_EXPORT_HEIGHT,
  wrapExportLine, getMapExportLayout,
} from './mapExportLayout';

interface MapExportOptions extends MapExportText {
  source: HTMLCanvasElement;
  lightMode: boolean;
  size?: MapExportSize;
}

async function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  // A data URL keeps the export path deterministic across browsers where a WebGL-backed
  // canvas can leave toBlob's callback pending while the context is being flushed.
  const dataUrl = canvas.toDataURL('image/png');
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  if (blob.size === 0) throw new Error('Could not create the export image');
  return blob;
}

function roundedRectPath(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function pill(context: CanvasRenderingContext2D, x: number, centerY: number, width: number, height: number, color: string) {
  context.fillStyle = color;
  roundedRectPath(context, x, centerY - height / 2, width, height, height / 2);
  context.fill();
}

const POSTER_COLORS = {
  light: { background: '#f4f1ea', foreground: '#1c1917', muted: '#5f5b55', faint: '#78736c', border: 'rgba(28, 25, 23, 0.14)', keyHeading: '#ffffff' },
  dark: { background: '#121214', foreground: '#f4f4f5', muted: '#b4b4bb', faint: '#9a9aa2', border: 'rgba(244, 244, 245, 0.16)', keyHeading: '#1f1f23' },
};

/** Compose the rendered map into a shareable poster: heading, framed map, key and link. */
export async function createMapExport({ source, lightMode, size = DEFAULT_MAP_EXPORT_SIZE, ...text }: MapExportOptions): Promise<Blob> {
  if (source.width === 0 || source.height === 0) {
    throw new Error('The map is not ready to export');
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the export image');
  const plan = planMapExport(text, source.width < source.height, measurerFor(context));
  const layout = layoutFromPlan(plan, source.width, source.height, size);
  canvas.width = layout.width;
  canvas.height = layout.height;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';

  const colors = lightMode ? POSTER_COLORS.light : POSTER_COLORS.dark;
  const m = plan.metrics;
  const s = layout.scale;
  const { sourceRect, mapRect } = layout;
  const left = mapRect.x;
  const right = mapRect.x + mapRect.width;
  const footerTop = mapRect.y + mapRect.height;

  context.fillStyle = colors.background;
  context.fillRect(0, 0, canvas.width, canvas.height);

  // The map, framed with rounded corners and a hairline border.
  const radius = m.radius * s;
  context.save();
  roundedRectPath(context, mapRect.x, mapRect.y, mapRect.width, mapRect.height, radius);
  context.clip();
  context.drawImage(source, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height, mapRect.x, mapRect.y, mapRect.width, mapRect.height);
  context.restore();
  context.strokeStyle = colors.border;
  context.lineWidth = Math.max(1, s);
  roundedRectPath(context, mapRect.x, mapRect.y, mapRect.width, mapRect.height, radius);
  context.stroke();

  context.textBaseline = 'middle';
  context.textAlign = 'left';
  if (plan.eyebrow) {
    context.fillStyle = colors.muted;
    context.font = font(EYEBROW_WEIGHT, m.eyebrow.size * s);
    context.fillText(plan.eyebrow.text, left, plan.eyebrow.y * s);
  }
  context.fillStyle = colors.foreground;
  context.font = font(TITLE_WEIGHT, m.title.size * s);
  context.fillText(plan.title.text, left, plan.title.y * s);

  context.fillStyle = colors.muted;
  context.font = font(LINE_WEIGHT, m.line.size * s);
  for (const line of plan.lines) context.fillText(line.text, left, line.y * s);

  if (plan.route) {
    context.font = font(ROUTE_WEIGHT, m.route.size * s);
    const [swatchWidth, swatchHeight] = m.route.swatch;
    const labelWidth = context.measureText(plan.route.label).width;
    const x = plan.route.beside ? right - labelWidth - (swatchWidth + m.route.gap) * s : left;
    pill(context, x, plan.route.y * s, swatchWidth * s, swatchHeight * s, plan.route.color);
    context.fillStyle = colors.foreground;
    context.fillText(plan.route.label, x + (swatchWidth + m.route.gap) * s, plan.route.y * s);
  }

  context.font = font(KEY_WEIGHT, m.key.size * s);
  for (const row of plan.keyRows) {
    const y = footerTop + row.y * s;
    // CIV-4910: the map's key pill (MapKeyPill). The pill clips its colours, so they fill it and meet in straight edges.
    const height = m.key.height * s;
    const last = row.cells[row.cells.length - 1];
    const keyPill = () => roundedRectPath(context, left, y - height / 2, (last.x + last.width) * s, height, height / 2);
    context.save();
    keyPill();
    context.clip();
    for (const cell of row.cells) {
      const faded = cell.opacity != null;
      context.fillStyle = (faded ? null : cell.color) ?? colors.keyHeading;
      // Whole pixels, so no light line shows between two colours.
      const from = Math.round(left + cell.x * s);
      context.fillRect(from, y - height / 2, Math.round(left + (cell.x + cell.width) * s) - from, height);
      if (faded && cell.color) {
        // A line drawn faded on the map: its colour at that opacity, as the map key shows it.
        context.globalAlpha = cell.opacity!;
        context.fillStyle = cell.color;
        context.fillRect(from, y - height / 2, Math.round(left + (cell.x + cell.width) * s) - from, height);
        context.globalAlpha = 1;
      }
    }
    const title = row.cells.find(cell => !cell.color);
    if (title) {
      // The heading's own border, kept off the colours: twice the width, half of it clipped away.
      context.beginPath();
      context.rect(left, y - height / 2, title.width * s, height);
      context.clip();
      context.strokeStyle = colors.border;
      context.lineWidth = Math.max(1, s) * 2;
      keyPill();
      context.stroke();
    }
    context.restore();
    for (const cell of row.cells) {
      context.fillStyle = cell.opacity != null ? (cell.color && readableTextOnFaded(cell.color, cell.opacity)) || colors.foreground : cell.color ? readableTextOn(cell.color) : colors.muted;
      context.fillText(cell.label, left + (cell.x + cell.textX) * s, y);
    }
  }

  context.fillStyle = colors.foreground;
  context.font = font(BRAND_WEIGHT, m.brand.size * s);
  context.textAlign = plan.portrait ? 'left' : 'right';
  context.fillText(plan.brand.text, plan.portrait ? left : right, footerTop + plan.brand.y * s);

  context.fillStyle = colors.muted;
  context.font = font(SOURCE_WEIGHT, m.source.size * s);
  for (const line of [...plan.source, ...plan.credits]) context.fillText(line.text, plan.portrait ? left : right, footerTop + line.y * s);

  context.fillStyle = colors.faint;
  context.font = font(CREDIT_WEIGHT, m.credit.size * s);
  const creditFit = fitText(value => context.measureText(value).width, plan.credit.text, mapRect.width);
  context.fillText(creditFit, plan.portrait ? left : right, footerTop + plan.credit.y * s);
  context.textAlign = 'left';

  return canvasToBlob(canvas);
}

export type MapExportBlockReason = keyof typeof MAP_EXPORT_BLOCKED_MESSAGES;

/** Raised when exporting now would save an image that is missing route data. */
export class MapExportBlockedError extends Error {
  constructor(public readonly reason: MapExportBlockReason) {
    super(MAP_EXPORT_BLOCKED_MESSAGES[reason]);
    this.name = 'MapExportBlockedError';
  }
}

export { MAP_EXPORT_BLOCKED_MESSAGES };

/** The parts of a MapLibre map the export readiness check needs. */
export interface MapExportReadinessTarget {
  loaded(): boolean;
  areTilesLoaded(): boolean;
  isMoving(): boolean;
  triggerRepaint(): void;
  once(type: 'idle', listener: () => void): unknown;
  off(type: 'idle', listener: () => void): unknown;
}

interface WaitForMapExportReadyOptions {
  map: MapExportReadinessTarget;
  /** True while agency route data for the current view is still downloading. */
  isDataLoading: () => boolean;
  /** True when some agency data for the current view failed to load. */
  hasFailedData?: () => boolean;
  /** True when at least one route is drawn in the current view. */
  hasRenderedRoutes: () => boolean;
  /** True when the view has route data even though none is drawn (every route is hidden by filters). */
  hasRouteData?: () => boolean;
  timeoutMs?: number;
  pollMs?: number;
  /** How long a fully loaded view must stay empty before it is reported as having no routes. */
  emptyGraceMs?: number;
}

/**
 * Resolve once the map has finished loading everything for the current view and has
 * drawn a full frame, or reject with a plain-language reason. Never waits forever.
 */
export async function waitForMapExportReady({
  map,
  isDataLoading,
  hasFailedData = () => false,
  hasRenderedRoutes,
  hasRouteData = () => false,
  timeoutMs = 30000,
  pollMs = 250,
  emptyGraceMs = 3000,
}: WaitForMapExportReadyOptions): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const settled = () => !isDataLoading() && map.loaded() && map.areTilesLoaded() && !map.isMoving();
  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const waitForIdle = (ms: number) => new Promise<boolean>(resolve => {
    const onIdle = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      map.off('idle', onIdle);
      resolve(false);
    }, ms);
    map.once('idle', onIdle);
    // 'idle' only fires after a render, so ask for one in case the map is already idle.
    map.triggerRepaint();
  });

  let emptySince: number | null = null;
  while (Date.now() < deadline) {
    if (hasFailedData()) throw new MapExportBlockedError('failed-networks');
    if (settled()) {
      const idle = await waitForIdle(Math.max(0, deadline - Date.now()));
      // Re-check: new data may have arrived (and started loading) while waiting.
      if (idle && settled()) {
        if (hasFailedData()) throw new MapExportBlockedError('failed-networks');
        if (hasRenderedRoutes()) return;
        // A view can briefly look empty right before newly requested data arrives.
        emptySince ??= Date.now();
        if (Date.now() - emptySince >= emptyGraceMs) {
          // Routes only hidden by filters still make a real image of this view.
          if (hasRouteData()) return;
          throw new MapExportBlockedError('no-routes');
        }
      } else {
        emptySince = null;
      }
    } else {
      emptySince = null;
    }
    await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
  throw new MapExportBlockedError('timeout');
}

/** File name for an export: lowercase letters, numbers and dashes only. */
export function mapExportFilename(name: string): string {
  const base = name.trim().replace(/\.png$/i, '');
  return `${slugifyForFilename(base) || 'atlas-map'}.png`;
}

export function downloadMapExport(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = mapExportFilename(filename);
  link.click();
  URL.revokeObjectURL(url);
}

/** Whether this browser can send a PNG to its native share sheet. */
export function canShareMapExport(): boolean {
  if (typeof navigator === 'undefined' || typeof File === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [new File([''], 'atlas-map.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

/** Share the exported PNG through the device/browser's native share sheet. */
export async function shareMapExport(blob: Blob, title: string, filename: string = title): Promise<void> {
  if (!canShareMapExport()) throw new Error('This browser cannot share image files');
  const file = new File([blob], mapExportFilename(filename), { type: 'image/png' });
  await navigator.share({
    title: `${title.trim() || DEFAULT_EXPORT_TITLE} · Atlas`,
    text: `Map exported from ${ATLAS_BYLINE}`,
    files: [file],
    ...(FEATURES.shareUtm && typeof window !== 'undefined'
      ? { url: withShareTags(window.location.href, SHARE_UTM_MEDIUM_IMAGE) }
      : {}),
  });
}
