import type { ReactNode } from 'react';
import DocsPageLayout from '../../components/ui/DocsPageLayout';
import PageShell from '../../components/ui/PageShell';
import EmptyPage from '../../components/ui/EmptyPage';
import { loadingText } from '../../../shared/noticeCopy';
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
  /** For an error or not-ready page: rendered as EmptyPage with the same title, body, action, `above` and `maxWidth`. */
  empty?: { title: ReactNode; body?: ReactNode; action?: ReactNode } | null;
  children?: ReactNode;
};

/** The one shell for Live's report pages (Summary, Full report, agency): their loading line and error page, and the loaded page's wrapper. */
export default function LiveReportShell({ above, maxWidth, wrapper = 'docs', loadingTitle, empty, children }: Props) {
  if (empty) return <EmptyPage title={empty.title} body={empty.body} action={empty.action} above={above} maxWidth={maxWidth} />;
  const body = loadingTitle != null ? (
    <>
      {above && <div className="mt-24">{above}</div>}
      <p className={above ? 'mt-2 text-sm text-[var(--text-muted)]' : 'mt-24 text-sm text-[var(--text-muted)]'} aria-busy="true">{loadingText(loadingTitle)}</p>
    </>
  ) : children;
  return wrapper === 'page'
    ? <PageShell variant="wide" maxWidth={maxWidth}>{body}</PageShell>
    : <DocsPageLayout width="wide">{body}</DocsPageLayout>;
}
