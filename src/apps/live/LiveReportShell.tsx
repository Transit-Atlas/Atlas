import type { ReactNode } from 'react';
import DocsPageLayout from '../../components/ui/DocsPageLayout';
import PageShell from '../../components/ui/PageShell';
import EmptyPage from '../../components/ui/EmptyPage';
import PageLoadState from '../../components/ui/PageLoadState';
import { loadErrorText } from '../../../shared/noticeCopy';
import type { LiveV3 } from '../../../shared/liveDashboard';
import { withNiceNames } from './routeReport';

/**
 * A malformed file must not blank the page: fall back to the raw names and let each section's boundary report its own problem.
 */
export function withNiceNamesOrRaw(v3: LiveV3): LiveV3 {
  try { return withNiceNames(v3); } catch { return v3; }
}

type Props = {
  /** Back line above the title. The agency page passes none, as today. */
  above?: ReactNode;
  /** The page column's width, for a page whose loaded state is wider than the default. */
  maxWidth?: string;
  /** Which wrapper the loaded (and loading) page uses: the docs layout, or a bare PageShell at `maxWidth`. */
  wrapper?: 'docs' | 'page';
  /** While loading, the title the loading line names. */
  loadingTitle?: string;
  /** CIV-6163: a load that failed: the page keeps its title, back line and link, and its body is the shared "couldn't load" line with Retry. */
  failed?: { title: ReactNode; action?: ReactNode; onRetry: () => void } | null;
  /** For a not-ready page (no analysis, unknown route): rendered as EmptyPage with the same title, body, action, `above` and `maxWidth`. */
  empty?: { title: ReactNode; body?: ReactNode; action?: ReactNode } | null;
  children?: ReactNode;
};

/** The one shell for Live's report pages (Summary, Full report, agency): their loading line and error page, and the loaded page's wrapper. */
export default function LiveReportShell({ above, maxWidth, wrapper = 'docs', loadingTitle, failed, empty, children }: Props) {
  if (empty) return <EmptyPage title={empty.title} body={empty.body} action={empty.action} above={above} maxWidth={maxWidth} />;
  // CIV-6163 (Ryan picked 1): a failed read names the page ("TTC 501 couldn't load.") with the shared Retry, never a local-server hint.
  if (failed && loadingTitle != null) {
    return <EmptyPage title={failed.title} block={<PageLoadState state="error" what={loadingTitle} failed={loadErrorText(loadingTitle)} onRetry={failed.onRetry} place="inline" />} action={failed.action} above={above} maxWidth={maxWidth} />;
  }
  // CIV-6163 (Ryan picked 1): loading and a failed load use the one page load look every page that isn't a map shares.
  const body = loadingTitle != null ? (
    <>
      {above && <div className="mt-24">{above}</div>}
      <PageLoadState state="loading" what={loadingTitle} onRetry={() => {}} />
    </>
  ) : children;
  return wrapper === 'page'
    ? <PageShell variant="wide" maxWidth={maxWidth}>{body}</PageShell>
    : <DocsPageLayout width="wide">{body}</DocsPageLayout>;
}
