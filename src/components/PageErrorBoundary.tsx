import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import ErrorBoundary from './ErrorBoundary';

/**
 * CIV-7179: around every page, so a page whose code file can't be loaded says so instead of going blank. Retry loads the
 * address again, since React keeps a failed code file's failure for as long as the page is open.
 */
export default function PageErrorBoundary({ children, reload = () => window.location.reload() }: { children: ReactNode; reload?: () => void }) {
  const { pathname } = useLocation();
  return <ErrorBoundary clearOn={pathname} onRetry={reload}>{children}</ErrorBoundary>;
}
