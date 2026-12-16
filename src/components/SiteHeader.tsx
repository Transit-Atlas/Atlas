import type { MouseEvent } from 'react';
import ArrowLink from './ui/ArrowLink';
import AppLink from './ui/AppLink';
import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { showResearchLinks } from '../data/research';
import AtlasLogo from './AtlasLogo';
import { ATLAS_BYLINE, DOCS_PAGE_TITLE, GO_TO_ATLAS_LABEL, INTERNAL_NAV_LABEL, SKIP_TO_CONTENT, SITE_NAV_LABEL } from '../../shared/noticeCopy';
import { ABOUT_PATH, DOCS_PATH } from '../../shared/pagePaths';
import { PAGE_NAMES } from '../../shared/pageNames';
import { HEADER_TAG_INTERNAL } from '../../shared/siteMode';
import { INTERNAL_HEADER_LINKS, internalLinkHasArrow } from '../../shared/internalPages';
import { HOME_PATH } from '../../shared/rules/paths';

/** Where the shared header's and footer's logo goes: the About home page (#1509). */
export const ABOUT_HOME_PATH = ABOUT_PATH;

/** The id of the shared page shell's main element, the skip link's target (CIV-6113). */
export const MAIN_CONTENT_ID = 'main-content';

/**
 * The shared page header. Its logo always opens the About home page and "Go to Atlas" opens the map (#1509; Ryan,
 * 2026-11-14: "like we already have the go to atlas button so confusing"), so the two never lead to the same place.
 * Agencies is in the footer only (CIV-1771, Ryan).
 */
export default function SiteHeader({ showWordmark = true, showSkipLink = true }: { showWordmark?: boolean; showSkipLink?: boolean }) {
  // CIV-6113: activating the skip link moves focus to the page heading (else main), giving it tabIndex -1 there so
  // the shell's static HTML stays as CIV-5347 froze it; the header sits inside main, so main itself would loop Tab
  // back to this link. The href names that target for anything that follows it without the handler running.
  const skipToContent = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('main');
    if (!target) return;
    event.preventDefault();
    target.tabIndex = -1;
    target.focus();
  };
  return (
    <header className="flex flex-col gap-y-3">
      {/* CIV-6113: hidden until keyboard focus reaches it, then the way past the header to the page's main content. */}
      {showSkipLink && <a href={`#${MAIN_CONTENT_ID}`} onClick={skipToContent} className="absolute left-0 top-0 z-50 h-px w-px overflow-hidden whitespace-nowrap [clip-path:inset(50%)] focus:h-auto focus:w-auto focus:overflow-visible focus:[clip-path:none] focus:rounded-full focus:border focus:border-[var(--border-primary)] focus:bg-[var(--bg-panel)] focus:px-3 focus:py-1.5 focus:text-sm focus:font-bold focus:text-[var(--text-primary)]">{SKIP_TO_CONTENT}</a>}
      {/* CIV-1872 : the local-only links, in the same text style, on their
          own row above the public ones; dev server only. */}
      {FEATURES.internal && (
        <nav aria-label={INTERNAL_NAV_LABEL} className="-mx-3 flex items-center justify-between gap-4 rounded-lg bg-[var(--control-active-bg)] px-3 py-1.5 text-sm font-bold text-[var(--text-muted)]">
          {/* The word on the left lines up with the Atlas wordmark below (the band's padding sits outside it). */}
          <span className="text-[var(--control-active-fg)]">{HEADER_TAG_INTERNAL}</span>
          <span className="flex items-center gap-3 whitespace-nowrap sm:gap-4">
            {INTERNAL_HEADER_LINKS.map(link => internalLinkHasArrow(link)
              ? <ArrowLink key={link.path} tone="quiet" href={link.path}>{link.label}</ArrowLink>
              : <AppLink key={link.path} to={link.path} className="hover:text-[var(--text-primary)]">{link.label}</AppLink>)}
          </span>
        </nav>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {showWordmark ? (
          <AtlasLogo href={ABOUT_HOME_PATH} ariaLabel={ATLAS_BYLINE} showMark={false} size="page" hideByline />
        ) : <span aria-hidden="true" />}
        <nav aria-label={SITE_NAV_LABEL} className="flex items-center gap-3 sm:gap-4 whitespace-nowrap text-sm font-bold text-[var(--text-muted)]">
          {showResearchLinks() && <AppLink to={FEATURE_ROUTES.research} className="hover:text-[var(--text-primary)]">{PAGE_NAMES.research}</AppLink>}
          {/* CIV-1301: phones drop Docs (it is in the footer) so the other links fit on one line. */}
          <AppLink to={DOCS_PATH} className="hidden hover:text-[var(--text-primary)] sm:inline">{DOCS_PAGE_TITLE}</AppLink>
          <ArrowLink tone="quiet" href={HOME_PATH}>{GO_TO_ATLAS_LABEL}</ArrowLink>
        </nav>
      </div>
    </header>
  );
}
