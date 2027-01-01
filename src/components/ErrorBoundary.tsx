import { devHintsOn } from '../lib/devHints';
import React from 'react';
import { ANALYZE_DEV_HINT } from '../lib/liveReportData';
import { RETRY_LABEL, VIEW_ERROR_TEXT } from '../../shared/noticeCopy';
import { reportError } from '../lib/errorReports';
import { isCodeMissing, reloadIfCodeMissing } from '../utils/appUpdate';
import { keepMapLink } from '../utils/mapLinkAfterReload';

interface Props {
  children: React.ReactNode;
  label?: string;
  /** What Retry does instead of drawing the children again. */
  onRetry?: () => void;
  /** When this changes, an error on screen clears: the visitor has gone somewhere else. */
  clearOn?: string;
  /** Loads the address again; tests pass their own. */
  reload?: () => void;
}

interface State {
  hasError: boolean;
  /** The error is a code file that didn't load. React keeps that failure, so only loading the page again can help (CIV-7210). */
  codeMissing: boolean;
  /** Bumped on Retry so children remount instead of reusing broken state. */
  resetKey: number;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false, codeMissing: false, resetKey: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { hasError: true, codeMissing: isCodeMissing(error) };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', this.props.label ?? 'view', error, info.componentStack);
    // CIV-7179: its code file is gone after a deploy: load the page again, once.
    reloadIfCodeMissing(error);
    // CIV-3836: the same error goes to Sentry where error reports are on (production with a DSN).
    reportError(error, this.props.label ?? 'view');
    // Developers get the rebuild command here; the page text never carries it.
    if (devHintsOn() && this.props.label?.includes('older version')) console.info(`[Live] Rebuild the analysis with ${ANALYZE_DEV_HINT}`);
  }

  componentDidUpdate(previous: Props) {
    if (this.state.hasError && previous.clearOn !== this.props.clearOn) this.setState({ hasError: false });
  }

  private handleRetry = () => {
    if (this.props.onRetry) { this.props.onRetry(); return; }
    if (this.state.codeMissing) {
      keepMapLink();
      (this.props.reload ?? (() => window.location.reload()))();
      return;
    }
    this.setState(s => ({ hasError: false, resetKey: s.resetKey + 1 }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-sm text-[var(--text-dim)]">
          <p>{this.props.label ?? VIEW_ERROR_TEXT}</p>
          <button
            type="button"
            className="px-3 py-1.5 rounded-full bg-[var(--bg-btn-hover)] text-[var(--text-primary)]"
            onClick={this.handleRetry}
          >
            {RETRY_LABEL}
          </button>
        </div>
      );
    }
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}
