import { useEffect, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { PanelCloseButton } from './ui/PanelHeader';
import { CARD_NOTE, FLOATING_CARD, Z_MODAL_BG, Z_MODAL_TOP } from '../styles';
import Pill from './ui/Pill';
import { canShareMapExport, createMapExport, DEFAULT_MAP_EXPORT_SIZE, downloadMapExport, getMapExportLayout, MAP_EXPORT_SIZES, MapExportBlockedError, shareMapExport, type MapExportSizeId } from '../utils/mapExport';
import type { MapExportBox, MapExportDetails } from '../utils/mapExportDetails';
import { trackEvent } from '../lib/analytics';
import { CLOSE_PLACES, closeLabel, MAP_EXPORT_NOT_READY, MAP_EXPORT_PROGRESS, MAP_EXPORT_WAITING, EXPORT_MAP_TITLE } from '../../shared/noticeCopy';

interface Props {
  open: boolean;
  /** Map canvas size in device pixels (no longer shown in the dialog). */
  sourceSize: { width: number; height: number } | null;
  /** Resolves with the map canvas once the current view has fully loaded and drawn. */
  prepareSource: () => Promise<HTMLCanvasElement>;
  /** Undo any export-only styling prepareSource applied to the map. */
  releaseSource?: () => void;
  /** Describes the view as drawn right now: place, filter, colour key and file name. */
  describe: (box?: MapExportBox) => MapExportDetails;
  lightMode: boolean;
  onClose: () => void;
}

/** Plain-words hint under each size name (the pixel sizes stay internal). */
const SIZE_HINTS: Record<MapExportSizeId, string> = {
  social: 'For sharing',
  standard: 'Everyday',
  high: 'Sharper',
};

export default function MapExportDialog({ open, prepareSource, releaseSource, describe, lightMode, onClose }: Props) {
  const [exportingMode, setExportingMode] = useState<'download' | 'share' | null>(null);
  const [waitingForMap, setWaitingForMap] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareSupported, setShareSupported] = useState(false);
  const [selectedSizeId, setSelectedSizeId] = useState<MapExportSizeId>(DEFAULT_MAP_EXPORT_SIZE.id);

  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (open) setShareSupported(canShareMapExport());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleExport = async (mode: 'download' | 'share') => {
    if (exportingMode) return;
    setExportingMode(mode);
    setError(null);
    try {
      const size = MAP_EXPORT_SIZES.find(candidate => candidate.id === selectedSizeId) ?? DEFAULT_MAP_EXPORT_SIZE;
      // Never export a half-loaded map: wait until every route for this view is drawn.
      setWaitingForMap(true);
      let source: HTMLCanvasElement;
      try {
        source = await prepareSource();
      } finally {
        setWaitingForMap(false);
      }
      // The dialog was closed while waiting; do not save anything unexpectedly.
      if (!openRef.current) return;
      // Describe the view only now that every route is drawn, so the text and key match the image.
      // Landscape exports crop the screen to the preset's shape: describe only what stays in.
      const layout = getMapExportLayout(source.width, source.height, size, describe());
      const pixelRatio = source.clientWidth > 0 ? source.width / source.clientWidth : 1;
      const { x, y, width, height } = layout.sourceRect;
      const details = describe([[x / pixelRatio, y / pixelRatio], [(x + width) / pixelRatio, (y + height) / pixelRatio]]);
      const blob = await createMapExport({
        source,
        title: details.title,
        eyebrow: details.eyebrow,
        lines: details.lines,
        route: details.route,
        key: details.key,
        keyTitle: details.keyTitle,
        citation: details.citation,
        credits: details.credits,
        lightMode,
        size,
      });
      releaseSource?.();
      if (mode === 'share') {
        await shareMapExport(blob, details.title, details.filename);
      } else {
        downloadMapExport(blob, details.filename);
      }
      trackEvent('map_exported', { mode, size: size.id });
      onClose();
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return;
      setError(shareError instanceof MapExportBlockedError ? shareError.message : MAP_EXPORT_NOT_READY);
    } finally {
      releaseSource?.();
      setExportingMode(null);
    }
  };

  return (
    <div
      className={`fixed inset-0 ${Z_MODAL_BG} flex items-center justify-center bg-black/35 px-4`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-export-title"
        className={`${FLOATING_CARD} ${Z_MODAL_TOP} w-full max-w-md p-5`}
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="map-export-title" className="text-sm font-black text-[var(--text-primary)]">{EXPORT_MAP_TITLE}</h2>
            <p className={`mt-1 ${CARD_NOTE}`}>A picture of this map, with whose schedules it shows, when the data was updated, and the Atlas link.</p>
          </div>
          <PanelCloseButton onClick={onClose} label={closeLabel(CLOSE_PLACES.exportDialog)} size="plain" />
        </div>

        {waitingForMap && <p role="status" className={`mt-2 ${CARD_NOTE}`}>{MAP_EXPORT_WAITING}</p>}
        {error && <p role="alert" className="mt-2 text-xs font-bold text-[var(--status-negative-text)]">{error}</p>}

        <div className="mt-5 grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-primary)] p-1">
          {MAP_EXPORT_SIZES.map(size => (
            // #1754: the shared Pill (control tone), so only the picked size reads as selected and hover stays lighter than it.
            <Pill
              key={size.id}
              selected={selectedSizeId === size.id}
              onClick={() => setSelectedSizeId(size.id)}
              className="!rounded-lg !px-2 !py-2 !whitespace-normal font-black"
            >
              <span className="block">{size.label}</span>
              <span className="mt-0.5 block text-xs font-bold opacity-75">{SIZE_HINTS[size.id]}</span>
            </Pill>
          ))}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleExport('download')}
            disabled={!!exportingMode}
            className="flex items-center gap-1.5 rounded-full border border-[var(--border-primary)] px-3.5 py-2 text-xs font-black text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingMode === 'download' ? (waitingForMap ? MAP_EXPORT_PROGRESS.waitingForMap : MAP_EXPORT_PROGRESS.download) : 'Download PNG'}
          </button>
          {shareSupported && (
            <button
              type="button"
              onClick={() => void handleExport('share')}
              disabled={!!exportingMode}
              className="flex items-center gap-1.5 rounded-full border border-[var(--border-primary)] px-3.5 py-2 text-xs font-black text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Share2 className="h-3.5 w-3.5" />
              {exportingMode === 'share' ? (waitingForMap ? MAP_EXPORT_PROGRESS.waitingForMap : MAP_EXPORT_PROGRESS.share) : 'Share image'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
