import Pill from './Pill';
import { AGENCY_DATA_LOAD_FAILED, loadingText } from '../../../shared/noticeCopy';
import type { LoadStatus } from '../../hooks/loadState.ts';

/**
 * CIV-2003: a docs-style page's loading line and its "could not load" line with Retry. CIV-6163 (Ryan, 2026-12-21, picked 1:
 * "One look for every page; the maps keep their loading pill"): every page that isn't a map shows its load this way, keeping
 * its own failure words where they already say what failed (`failed`).
 */
export default function PageLoadState({ state, what, failed = AGENCY_DATA_LOAD_FAILED, onRetry }: { state: Exclude<LoadStatus, 'ready'>; what: string; failed?: string; onRetry: () => void }) {
  return state === 'loading'
    ? <p className="mt-12 text-sm text-[var(--text-dim)]" aria-busy="true">{loadingText(what)}</p>
    : (
      <div className="mt-12 flex flex-col items-start gap-3 text-sm text-[var(--text-dim)]">
        <p>{failed}</p>
        <Pill tone="outline" size="segment" onClick={onRetry}>Retry</Pill>
      </div>
    );
}
