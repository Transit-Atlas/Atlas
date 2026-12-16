import { useEffect, useRef, type ReactNode } from 'react';
import SiteHeader from '../SiteHeader';
import SiteFooter from '../SiteFooter';

/**
 * Outer frame of a content page (About, Docs, Changelog, Terms, Research): app background,
 * centred max-w-5xl column, site header on top.
 * The site header is always pinned to the top while the page scrolls, so it behaves the same on every page (CIV-1708).
 * `footer` adds the site footer, pinned to the bottom of the viewport on short pages.
 * `method` is a research page's "Method" section (CIV-1167), set off above the footer.
 * `docs` is the narrower gutter used by reading pages; `wide` is the roomier landing-page gutter.
 * CIV-4614 (Ryan: "The header/menu bar should be the same code on all pages"): the header sits in its own row at the one
 * site-wide width and gutter (HEADER_COLUMN), outside the page column, so no page's `variant` or `maxWidth` can move it.
 * `skipLink={false}` leaves the header's skip link out (EmptyPage's not-found stubs, whose HTML CIV-5347 froze).
 */
const GUTTER = {
  docs: 'px-5 sm:px-8',
  wide: 'px-6 sm:px-10 lg:px-16',
} as const;
/** The site header's one width and gutter on every page (the /internal page's). */
export const HEADER_COLUMN = `${GUTTER.wide} mx-auto w-full max-w-5xl` as const;

export default function PageShell({ variant = 'docs', footer = true, skipLink = true, maxWidth = 'max-w-5xl', method, children }: { variant?: keyof typeof GUTTER; footer?: boolean; skipLink?: boolean; /** Tailwind max-width class for the column (default max-w-5xl). */ maxWidth?: string; method?: ReactNode; children: ReactNode }) {
  // CIV-1897: the pinned header's height (taller with the internal row) as --page-header-h, so a sticky side menu sits the same gap below it.
  const mainRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const main = mainRef.current, header = headerRef.current;
    if (!main || !header || typeof ResizeObserver === 'undefined') return;
    const set = () => main.style.setProperty('--page-header-h', `${header.getBoundingClientRect().height}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);
  return (
    <main ref={mainRef} className="flex min-h-screen flex-col overflow-x-clip bg-[var(--bg-app)] py-8 text-[var(--text-primary)]">
      <div ref={headerRef} data-page-header className="sticky top-0 z-30 -my-3 bg-[var(--bg-app)] py-3">
        <div className={HEADER_COLUMN}><SiteHeader showSkipLink={skipLink} /></div>
      </div>
      <div className={`flex w-full flex-1 flex-col ${GUTTER[variant]}`}><div className={`mx-auto flex w-full ${maxWidth} flex-1 flex-col`}>
        <div className="flex-1">{children}</div>
        {method && <section data-research-method className="mx-auto mt-8 w-full max-w-3xl border-t border-[var(--border-primary)] pt-10 sm:mt-16">{method}</section>}
        {footer && <SiteFooter />}
      </div></div>
    </main>
  );
}
