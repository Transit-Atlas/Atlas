import { forwardRef, useEffect, useState } from 'react';
import { MAP_BADGE, MAP_PILL_HEIGHT, MAP_BADGE_LABEL } from '../../../styles';
import LegendItem from '../../../components/ui/LegendItem';
import { AgencyList, AgencyListRow } from '../../../components/ui/AgencyList';
import Panel, { PanelTitleBar } from '../../../components/ui/Panel';
import { LIVE_FEED_STATE_LABEL, LIVE_STATUS_LIST_TITLE, liveAgencyUpdatedText } from '../../../../shared/noticeCopy';
import { liveAgencyStatus, worstLiveStatus, type LiveAgencyFeed, type LiveStatus } from '../../../../shared/liveStatus';

/** The colour by state, the status tokens: the dot's, and the pill's word where it is coloured too. */
const STATUS_COLOR: Record<LiveStatus, string> = {
  live: 'var(--status-positive)',
  delayed: 'var(--status-caution)',
  unavailable: 'var(--status-negative)',
};
/** CIV-3237 (Ryan: colour the pill's "Delayed" text orange, as its dot): the states whose word takes the dot's colour. */
const COLORED_WORD: ReadonlySet<LiveStatus> = new Set(['delayed']);

/** CIV-2902 (#1797): one agency's status dot, by the shared Live / Delayed / Unavailable rule, for the Live panel. */
export function LiveStatusDot({ status }: { status: LiveStatus }) {
  return <LegendItem color={STATUS_COLOR[status]}>{null}</LegendItem>;
}

/** How often the pill and its list re-read the clock, so positions turn Delayed while no new poll arrives. */
const TICK_MS = 5_000;
function useNowSec() {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  return nowSec;
}

export interface LiveStatusRow { slug: string; name: string; status: LiveStatus; value: string }

/**
 * CIV-3237 (Ryan, 2026-11-29: "use the normal agency list layout but put updated x mins ago or smth"): the rows the Live
 * button's list shows. Only the agencies in view that are delayed or unavailable, one row each, its name and how long ago
 * its locations last updated. Empty when all are live. (The retry countdown stays in the map's loading pill, CIV-1768.)
 */
export function liveStatusRows(feeds: readonly LiveAgencyFeed[], nowSec: number): LiveStatusRow[] {
  return feeds.flatMap(f => {
    const status = liveAgencyStatus(f, nowSec);
    if (status === 'live') return [];
    return [{ slug: f.slug, name: f.name, status, value: liveAgencyUpdatedText(f.newestSec == null ? null : nowSec - f.newestSec) }];
  });
}

interface PillProps {
  feeds: readonly LiveAgencyFeed[];
  /** Whether its list is open, and the toggle; with nothing to list (all live) the pill isn't a button. */
  open?: boolean;
  onToggle?: () => void;
}

/**
 * CIV-2084 (Ryan picked 1): Live's status in the map's bottom bar, in the "Data up to" pill's style, with a dot: Live,
 * Delayed or Unavailable, the worst among the agencies in view. CIV-3237: when something is delayed or unavailable, a
 * click opens LiveStatusPanel in Live's card column, as the "Error" pill opens its card (CIV-1057); no hover text.
 */
export function LiveStatusPill({ feeds, open = false, onToggle }: PillProps) {
  const nowSec = useNowSec();
  const status = worstLiveStatus(feeds.map(f => liveAgencyStatus(f, nowSec)));
  if (!status) return null;
  const content = (
    // The shared swatch (LegendItem) for the dot, the word beside it.
    <LegendItem color={STATUS_COLOR[status]}>
      <span className={MAP_BADGE_LABEL} style={COLORED_WORD.has(status) ? { color: STATUS_COLOR[status] } : undefined}>{LIVE_FEED_STATE_LABEL[status]}</span>
    </LegendItem>
  );
  const pillClass = `${MAP_BADGE} ${MAP_PILL_HEIGHT}`;
  if (status === 'live' || !onToggle) return <div className={pillClass} role="status">{content}</div>;
  return (
    <button type="button" className={`${pillClass} cursor-pointer`} aria-expanded={open} onClick={onToggle} data-live-status-pill>
      {content}
    </button>
  );
}

/**
 * CIV-3237: the card the Live button opens, at the top of Live's card column above its route list, closed by a tap outside
 * it. Its rows are the agency list's (AgencyListRow, as the Live city list and the agencies list draw them): the name on the
 * left, the state's dot and "3 mins ago" on the right, where Near You puts a route's dot and frequency. Its title is
 * "Last Updated" (Ryan, 2026-11-30). Nothing renders when every agency in view is live.
 */
export const LiveStatusPanel = forwardRef<HTMLDivElement, { feeds: readonly LiveAgencyFeed[] }>(
  function LiveStatusPanel({ feeds }, ref) {
    const nowSec = useNowSec();
    const status = worstLiveStatus(feeds.map(f => liveAgencyStatus(f, nowSec)));
    const rows = liveStatusRows(feeds, nowSec);
    if (!status || status === 'live' || rows.length === 0) return null;
    return (
      <Panel enter ref={ref} className="shrink-0" data-testid="live-status-panel">
        <PanelTitleBar title={LIVE_STATUS_LIST_TITLE} />
        <AgencyList>
          {rows.map(r => (
            <AgencyListRow key={r.slug} primary={r.name} tags={(
              <LegendItem color={STATUS_COLOR[r.status]}>
                <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">{r.value}</span>
              </LegendItem>
            )} />
          ))}
        </AgencyList>
      </Panel>
    );
  },
);
