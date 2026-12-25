import React from 'react';
import { LocateFixed, Link2, Flag, Download } from 'lucide-react';
import MapZoomButtons from '../../MapZoomButtons';
import Panel from '../../ui/Panel';
import ListRow from '../../ui/ListRow';
import { HOVER_TRANSITION, MAP_BADGE, MAP_PILL_HEIGHT, MAP_CONTROLS_SLOT, MAP_NOTICE_SLOT, MAP_NOTICE_SLOT_RAISED, Z_PANEL } from '../../../styles';
import { REPORT_A_PROBLEM, ON_DEMAND_AREAS_FAILED, EXPORT_MAP_TITLE, LOCATE_ME_LABEL } from '../../../../shared/noticeCopy';

function MapNoticePill({ children, className = '', raised = false }: { children: React.ReactNode; className?: string; raised?: boolean }) {
  return (
    <div className={`${raised ? MAP_NOTICE_SLOT_RAISED : MAP_NOTICE_SLOT} ${Z_PANEL} pointer-events-none`} data-map-overlay="notice">
      <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT} max-w-full ${className}`}>
        {children}
      </div>
    </div>
  );
}

/**
 * Zones that failed to load must not read as "no on-demand service here" (CIV-50), so nothing hides that notice.
 * From 768 up it sits in the footer row beside the agencies loading pill (Interval, CIV-1057); 640-767 keeps it
 * here with any hint one row above. Phones show every error as one "Error" pill that lists them on a tap, with
 * any other hint one row above it.
 */
export function MapNotices({ isPhone, mapHint, onDemandNoticeInFooter, onDemandFailed }: {
  isPhone: boolean;
  mapHint: { text: string; error: boolean } | null;
  onDemandNoticeInFooter: boolean;
  onDemandFailed: boolean;
}) {
  return isPhone ? (
    mapHint && !mapHint.error && (
      <MapNoticePill className="px-3 py-1.5 text-xs text-[var(--text-muted)]">
        {mapHint.text}
      </MapNoticePill>
    )
  ) : (
    <>
      {!onDemandNoticeInFooter && onDemandFailed && (
        <MapNoticePill className="px-3 py-1.5 text-xs text-[var(--text-muted)]">
          <span role="alert">{ON_DEMAND_AREAS_FAILED}</span>
        </MapNoticePill>
      )}
      {mapHint && (
        <MapNoticePill raised={!onDemandNoticeInFooter && onDemandFailed} className="px-3 py-1.5 text-xs text-[var(--text-muted)]">
          <span role={mapHint.error ? 'alert' : undefined}>{mapHint.text}</span>
        </MapNoticePill>
      )}
    </>
  );
}

/** The right-click menu: copy a URL for the spot, or report a problem there. */
export function MapContextMenu({ x, y, onCopyLocationUrl, onReportIssue }: {
  x: number;
  y: number;
  onCopyLocationUrl: () => void;
  onReportIssue: () => void;
}) {
  return (
    <Panel
      className={`absolute ${Z_PANEL} pointer-events-auto`}
      style={{ left: x, top: y }}
    >
      <ListRow
        onClick={onCopyLocationUrl}
        className="justify-start gap-2"
      >
        <Link2 className="w-3.5 h-3.5 text-[var(--text-dim)] shrink-0" />
        <span className="text-xs font-bold text-[var(--text-primary)] whitespace-nowrap">Copy URL for here</span>
      </ListRow>
      <ListRow
        onClick={onReportIssue}
        className="justify-start gap-2"
      >
        <Flag className="w-3.5 h-3.5 text-[var(--text-dim)] shrink-0" />
        <span className="text-xs font-bold text-[var(--text-primary)] whitespace-nowrap">{REPORT_A_PROBLEM}</span>
      </ListRow>
    </Panel>
  );
}

/** Map controls — one stack keeps the gaps identical at every map size. */
export function MapControls({ exportEnabled, onExport, onZoomIn, onZoomOut, onLocate }: {
  exportEnabled: boolean;
  onExport: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocate: () => void;
}) {
  return (
    <div className={`${MAP_CONTROLS_SLOT} ${Z_PANEL} flex flex-col items-center gap-2 pointer-events-auto`} data-map-overlay="controls">
      {exportEnabled && (
        <button
          onClick={onExport}
          aria-label={EXPORT_MAP_TITLE}
          className={`box-border !h-8 !w-8 max-sm:!h-[32px] max-sm:!w-[32px] min-h-8 min-w-8 shrink-0 p-0 max-sm:hidden flex items-center justify-center rounded-full bg-[var(--bg-panel)] border border-[var(--border-primary)] text-[var(--text-dim)] backdrop-blur-md hover:text-[var(--accent)] hover:border-[var(--accent-border)] ${HOVER_TRANSITION}`}
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      )}
      {/* Phones zoom by pinching, so the + and − buttons show only from sm up (Ryan: "on mobile we should remove the zoom in zoom out buttons"). */}
      <MapZoomButtons className="max-sm:hidden" onZoomIn={onZoomIn} onZoomOut={onZoomOut} />
      <button
        onClick={onLocate}
        aria-label={LOCATE_ME_LABEL}
        className={`w-8 h-8 max-sm:w-[32px] max-sm:h-[32px] flex items-center justify-center rounded-full bg-[var(--bg-panel)] border border-[var(--border-primary)] text-[var(--text-dim)] backdrop-blur-md hover:text-[var(--accent)] hover:border-[var(--accent-border)] ${HOVER_TRANSITION}`}
      >
        <LocateFixed className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
