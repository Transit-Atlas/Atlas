import Announcement from './Announcement';
import Pill from './Pill';
import Spinner from './Spinner';
import { AGENCY_DATA_LOAD_FAILED, loadingText } from '../../../shared/noticeCopy';
import type { LoadStatus } from '../../hooks/loadState.ts';
import { PANEL_EMPTY } from '../../styles';

/** Where the state sits: a page's body (below its title), a side panel (its own padding and spinner), or inside a page's own frame. */
type Place = 'page' | 'panel' | 'inline';
const PLACE: Record<Place, string> = { page: 'mt-12', panel: PANEL_EMPTY, inline: 'mt-3' };

/**
 * CIV-2003: a docs-style page's loading line and its "could not load" line with Retry. CIV-6163 (Ryan, 2026-12-21, picked 1:
 * "One look for every page; the maps keep their loading pill"): every page that isn't a map shows its load this way, keeping
 * its own loading words (`loading`) and its own failure words where they already say what failed (`failed`).
 */
export default function PageLoadState({ state, what, loading, failed = AGENCY_DATA_LOAD_FAILED, onRetry, place = 'page' }: {
  state: Exclude<LoadStatus, 'ready'>;
  what: string;
  loading?: string;
  failed?: string;
  onRetry: () => void;
  place?: Place;
}) {
  const at = PLACE[place];
  return state === 'loading'
    ? (
      <div className={`${at} flex items-center gap-2 text-sm text-[var(--text-dim)]`}>
        {place === 'panel' && <Spinner />}
        <span aria-hidden>{loading ?? loadingText(what)}</span>
        <Announcement text={loading ?? loadingText(what)} />
      </div>
    )
    : (
      <div className={`${at} flex flex-col items-start gap-3 text-sm text-[var(--text-dim)]`}>
        <p role="alert">{failed}</p>
        <Pill tone="outline" size="segment" onClick={onRetry}>Retry</Pill>
      </div>
    );
}
