import Pill from './Pill';
import { AGENCY_DATA_LOAD_FAILED, loadingText } from '../../../shared/noticeCopy';
import type { LoadStatus } from '../../hooks/loadState.ts';

/**
 * CIV-2003: a docs-style page's loading line and its "could not load" line with Retry, the one look the agency pages
 * (Studio's Coverage) share while their agency list loads.
 */
export default function PageLoadState({ state, what, onRetry }: { state: Exclude<LoadStatus, 'ready'>; what: string; onRetry: () => void }) {
  return state === 'loading'
    ? <p className="mt-12 text-sm text-[var(--text-dim)]">{loadingText(what)}</p>
    : (
      <div className="mt-12 flex flex-col items-start gap-3 text-sm text-[var(--text-dim)]">
        <p>{AGENCY_DATA_LOAD_FAILED}</p>
        <Pill tone="outline" size="segment" onClick={onRetry}>Retry</Pill>
      </div>
    );
}
