import { Plus, Minus } from 'lucide-react';
import { ZOOM_IN_LABEL, ZOOM_OUT_LABEL } from '../../shared/noticeCopy';
import { HOVER_TRANSITION } from '../styles';

/** The zoom in / zoom out pair the maps share, so every map's controls look and sit the same. */
export default function MapZoomButtons({ onZoomIn, onZoomOut, className = '' }: { onZoomIn: () => void; onZoomOut: () => void; className?: string }) {
  return (
    <div className={`flex flex-col rounded-full bg-[var(--bg-panel)] border border-[var(--border-primary)] backdrop-blur-md overflow-hidden ${className}`.trim()}>
      <button
        onClick={onZoomIn}
        aria-label={ZOOM_IN_LABEL}
        className={`w-8 h-8 max-sm:w-[32px] max-sm:h-[32px] flex items-center justify-center text-[var(--text-dim)] border-b border-[var(--border-primary)] hover:text-[var(--accent)] ${HOVER_TRANSITION} cursor-pointer`}
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={onZoomOut}
        aria-label={ZOOM_OUT_LABEL}
        className={`w-8 h-8 max-sm:w-[32px] max-sm:h-[32px] flex items-center justify-center text-[var(--text-dim)] hover:text-[var(--accent)] ${HOVER_TRANSITION} cursor-pointer`}
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
