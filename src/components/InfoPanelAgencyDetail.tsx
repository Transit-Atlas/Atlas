import { useMemo } from 'react';
import { historyCoversText, AGENCY_NO_LIVE_OR_HISTORY, VIEW_ON_MAP, HISTORY_TAG, LIVE_TAG } from '../../shared/noticeCopy';
import { LiveIcon } from '../apps/live/components/LiveIcon';
import LinkCard from './ui/LinkCard';
import Tag from './ui/Tag';
import ListRow from './ui/ListRow';
import { LIVE_POLLING_ROUTES } from '../../shared/livePollingConfig';
import { nameCase, routeShortLabel } from '../../shared/format';
import { countOf } from '../../shared/overflowText';
import type { Agency } from '../App';
import type { HistoryAgencySummary } from './infoPanelTypes';

export function liveRouteLabel(r: { displayRouteShortName: string; displayName?: string }): string {
  if (r.displayName) return nameCase(r.displayName, 'route');
  return routeShortLabel(r.displayRouteShortName);
}

/** The About panel's page for one agency: View on map, its Live routes and its History. */
export default function InfoPanelAgencyDetail({ selectedSlug, selectedAgency, liveBySlug, historyBySlug, onAgencySelect, onLiveRouteClick, onClose }: {
  selectedSlug: string | null;
  selectedAgency: Agency | null | undefined;
  liveBySlug: ReadonlySet<string>;
  historyBySlug: ReadonlyMap<string, HistoryAgencySummary>;
  onAgencySelect?: (slug: string) => void;
  onLiveRouteClick?: (slug: string, routeShortName: string) => void;
  onClose: () => void;
}) {
  const selectedLiveRoutes = selectedSlug && liveBySlug.has(selectedSlug) ? LIVE_POLLING_ROUTES.filter(r => r.slug === selectedSlug) : [];
  const selectedHistory = selectedSlug ? historyBySlug.get(selectedSlug) : null;

  const historyYearsText = useMemo(() => {
    if (!selectedHistory?.routes) return '';
    const yearsSet = new Set<number>();
    for (const r of selectedHistory.routes as any[]) {
      for (const s of r.snapshots ?? []) {
        if (s.year) yearsSet.add(s.year);
      }
    }
    const years = [...yearsSet].sort((a, b) => a - b);
    if (years.length === 0) return '';
    if (years.length === 1) return `in ${years[0]}`;
    return `from ${years[0]} to ${years[years.length - 1]}`;
  }, [selectedHistory]);

  return (
    <div className="h-full overflow-y-auto px-5 py-4 space-y-4">
      {selectedAgency && (
        <>
          <LinkCard as="button"
            onClick={() => { onAgencySelect?.(selectedAgency.slug); onClose(); }} icon="chevron">{VIEW_ON_MAP}</LinkCard>

          {selectedLiveRoutes.length > 0 && (
            <div>
              <div className="mb-2">
                <Tag className="inline-block">{LIVE_TAG}</Tag>
              </div>
              <div className="space-y-1">
                {selectedLiveRoutes.map(r => (
                  <ListRow
                    key={r.displayRouteShortName}
                    variant="spaced"
                    onClick={() => { onLiveRouteClick?.(r.slug, r.displayRouteShortName); onClose(); }}
                    className="justify-start gap-2"
                  >
                    <LiveIcon className="w-3 h-3 text-[var(--accent)] shrink-0" />
                    <span className="text-xs text-[var(--text-primary)]">{liveRouteLabel(r)}</span>
                  </ListRow>
                ))}
              </div>
            </div>
          )}

          {selectedHistory && (
            <div>
              <div className="mb-2">
                <Tag className="inline-block">{HISTORY_TAG}</Tag>
              </div>
              <p className="text-xs text-[var(--text-dim)]">
                {historyCoversText(countOf(selectedHistory.routes.length, 'route'), historyYearsText)}
              </p>
            </div>
          )}

          {selectedLiveRoutes.length === 0 && !selectedHistory && (
            <p className="text-xs text-[var(--text-dim)]">{AGENCY_NO_LIVE_OR_HISTORY}</p>
          )}
        </>
      )}
    </div>
  );
}
