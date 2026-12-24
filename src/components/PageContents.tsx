import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { backLinkLabel, pageTopLinkLabel } from '../../shared/backLinks';
import AppLink from './ui/AppLink';
import { Fragment, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { ON_THIS_PAGE_LABEL } from '../../shared/noticeCopy';
import { STICK_BELOW_HEADER, TRANSITION_SLOW } from '../styles';
import { prefersReducedMotion } from '../utils/reducedMotion';

type PageContentsItem = { id: string; label: string };
/** A link to another page, listed under a line below the section links (CIV-4614), each with the in-Atlas › arrow. */
/** CIV-6894: links given the same `group` in a row sit under that heading; the open page is marked (`current`), not a link. */
export type PageContentsLink = { href: string; label: string; group?: string; current?: boolean };
/**
 * CIV-4925 (Ryan: "these back links could be in the table of contents like the tools is on the main one with the arrow
 * pointing back instead"): a subpage's way back to its parent page, listed with the page links, the arrow pointing back.
 * `label` is the parent page's name (PAGE_NAMES); screen readers hear the shared "Back to …" words.
 */
type PageContentsBack = { href: string; label: string };

/**
 * The reading line, in px from the top of the window: a section counts as being read once its top passes it. It sits
 * below the sticky header and below where a clicked or linked section's heading lands (SCROLL_BELOW_HEADER).
 */
const READING_LINE = 120;
/** Fallback for browsers without `scrollend`: how long a click keeps its section active while the page scrolls there. */
const CLICK_LOCK_MS = 1000;
/** Space kept above or below the active item when the list scrolls it into view. */
const LIST_SCROLL_MARGIN = 16;
/** How far the list fades out at an edge with more entries past it. */
const LIST_FADE_PX = 24;
/**
 * CIV-4893: how much taller than its box the list must be before it scrolls inside it. A short list can overflow its box by
 * a pixel or two (line heights, the active item's margins), which made a 4-item list scroll up and down by a hair.
 */
export const LIST_SCROLL_SLACK_PX = 2;
/** CIV-4893: whether the list scrolls inside its box: only when it is really taller than the room the window leaves. */
export const listScrolls = (scrollHeight: number, clientHeight: number): boolean => scrollHeight > clientHeight + LIST_SCROLL_SLACK_PX;

/**
 * The index of the section being read, or null before the first one starts. `tops` are the sections' tops relative to
 * the window. Over the last screen of scrolling the reading line slides down to the bottom of the window, so short
 * sections near the end each get their turn and the last section is active at the very bottom, even when its heading
 * can never reach the top (#1275).
 */
export function activeSectionIndex(tops: readonly number[], viewportHeight: number, remainingScroll: number): number | null {
  const slide = viewportHeight > 0 ? Math.max(0, 1 - Math.max(0, remainingScroll) / viewportHeight) : 0;
  const line = READING_LINE + Math.max(0, viewportHeight - READING_LINE) * slide;
  let found: number | null = null;
  tops.forEach((top, i) => { if (top <= line) found = i; });
  return found;
}

/**
 * Scroll-spy: the id of the section being read, measured from the sections' positions on every scroll and resize
 * (#1275: an observer band only updated when a section edge crossed it, so a page opened at a link, or a jump that
 * landed between sections, kept an earlier section or none). Back at the top nothing is highlighted. A click marks its
 * section active right away and holds it until the scroll it started finishes.
 */
function useActiveSection(ids: readonly string[]): [string | null, (id: string) => void, () => void] {
  const [active, setActive] = useState<string | null>(null);
  const lockedUntil = useRef(0);
  const key = ids.join('\n');
  useEffect(() => {
    if (ids.length === 0) return;
    const update = () => {
      if (Date.now() < lockedUntil.current) return;
      const root = document.documentElement;
      // Back at the top (page title in view): nothing is highlighted, as on first load.
      if (root.scrollTop <= 0) {
        setActive(null);
        return;
      }
      const sections = ids.map(id => document.getElementById(id));
      const tops = sections.map(el => (el ? el.getBoundingClientRect().top : Infinity));
      const i = activeSectionIndex(tops, window.innerHeight, root.scrollHeight - window.innerHeight - root.scrollTop);
      setActive(i == null ? null : ids[i]);
    };
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; update(); });
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
    // `key` stands in for `ids`, so a new array with the same ids does not re-subscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const hold = (value: string | null) => {
    setActive(value);
    lockedUntil.current = Date.now() + CLICK_LOCK_MS;
    window.addEventListener('scrollend', () => { lockedUntil.current = 0; }, { once: true });
  };
  const select = (id: string) => hold(id);
  /** Clears the mark at once and holds it clear while the page scrolls back to the top, as a section click holds its section. */
  const clear = () => hold(null);
  return [active, select, clear];
}

/**
 * Whether the page heading has scrolled up out of view, under the site header (the observer's top margin). The observer
 * fires once, as the heading's bottom crosses that line; at that moment a slowly scrolled heading's top is still below the
 * window's top, so testing `top < 0` kept the title hidden unless one fast scroll jumped it past (CIV-4893: "if i scroll
 * slowly it doesnt appear only if i scroll fast does the page name appear"). A heading below the window is not past.
 */
export function headingScrolledPast(entry: { isIntersecting: boolean; boundingClientRect: { top: number }; rootBounds: { top: number } | null }): boolean {
  return !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0);
}

/** CIV-5503: the one top offset of the side menu on wide screens, with or without its "On this page" title. */
export const MENU_TOP = 'lg:pt-14';

/** The line between two parts of the menu, with the same space above and below it. */
const MENU_DIVIDER = 'mt-3 border-t border-[var(--border-primary)] pt-3';

/** A heading inside the menu: "On this page" and a group of page links. */
const MENU_HEADING = 'text-xs font-black text-[var(--text-muted)]';
/** An entry that can be marked: the 2px line plus its padding sit in a negative margin, so text lines up marked or not. */
const MENU_ENTRY = '-ml-[10px] block border-l-2 pl-[8px]';
/** The one mark in the menu: the section being read, or the open page among the page links (CIV-6894). */
const ACTIVE_ENTRY = 'border-[var(--accent)] font-bold text-[var(--text-primary)]';

export default function PageContents({ items, title, links, pagesLabel, back, updated }: { items: readonly PageContentsItem[]; title?: string; pagesLabel?: string; links?: readonly PageContentsLink[]; back?: PageContentsBack; updated?: string }) {
  // Show the page title above the list once the real heading has scrolled up out of view.
  const [titleVisible, setTitleVisible] = useState(false);
  useEffect(() => {
    const heading = document.querySelector('main h1');
    if (!title || !heading || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setTitleVisible(headingScrolledPast(entry)),
      { rootMargin: '-72px 0px 0px 0px' },
    );
    observer.observe(heading);
    return () => observer.disconnect();
  }, [title]);
  // Desktop shows the list as a sticky sidebar. Smaller screens start it collapsed so the
  // page title and text are not pushed below the first screen.
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [active, select, clearActive] = useActiveSection(items.map(item => item.id));
  // A list taller than the window scrolls inside its box (#1279); keep the section being read in view there.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !active || list.scrollHeight <= list.clientHeight) return;
    const item = Array.from(list.children).find(el => el.getAttribute('href') === `#${active}`);
    if (!item) return;
    const box = list.getBoundingClientRect();
    const at = item.getBoundingClientRect();
    if (at.top < box.top) list.scrollTop -= box.top - at.top + LIST_SCROLL_MARGIN;
    else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom + LIST_SCROLL_MARGIN;
  }, [active]);
  // A scrolled list fades out at the edge with more entries past it, so a cut-off entry reads as "more" (#1279).
  const [more, setMore] = useState({ above: false, below: false });
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const update = () => {
      setScrolls(listScrolls(list.scrollHeight, list.clientHeight));
      const above = list.scrollTop > 1;
      const below = list.scrollTop + list.clientHeight < list.scrollHeight - 1;
      setMore(m => (m.above === above && m.below === below ? m : { above, below }));
    };
    update();
    list.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      list.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [isDesktop, items.length]);
  const fade = scrolls && (more.above || more.below)
    ? `linear-gradient(to bottom, ${more.above ? 'transparent' : '#000'}, #000 ${LIST_FADE_PX}px, #000 calc(100% - ${LIST_FADE_PX}px), ${more.below ? 'transparent' : '#000'})`
    : undefined;
  // Smooth-scroll to the section (jump if the system asks for reduced motion) and keep the URL hash in sync.
  const goTo = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    select(id);
    const reduce = prefersReducedMotion();
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    window.history.pushState(null, '', `#${id}`);
  };
  // The page name above the list takes the reader back to the top: smooth (instant when reduced motion is preferred),
  // the section part leaves the address by replacing it rather than adding a history entry per click, no section is
  // marked, as at the top on load, and keyboard focus lands on the page's main heading.
  const goToTop = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    clearActive();
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    const heading = document.querySelector('main h1');
    if (heading instanceof HTMLElement) {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  };
  // CIV-5503 (Ryan: "this should start lower on this page right like the \"on this page\" thing does"): a links-only menu
  // starts at the same height as a full one, whose top leaves room for its "On this page" title.
  // Ryan, on the Generate page's menu: "No need for the on this page on this page bc there is only 1 thing": a page with one
  // heading shows only its links to the other pages, without "On this page" and its one entry.
  const single = items.length <= 1;
  // CIV-6921: a menu of pages (the open one marked, CIV-6894) is the same closed box on phones with or without sections.
  const boxed = !single || (!isDesktop && !!links?.some(link => link.current));
  // Strategy, CIV-6921: a menu holding only links to other pages is named for those pages ("MCP"), as nothing in it is on this page.
  const menuLabel = (single && pagesLabel) || ON_THIS_PAGE_LABEL;
  const linksBox = ((links && links.length > 0) || back) ? (
          <div data-contents-links className={single ? `${boxed ? 'mt-2 ' : ''}space-y-2 text-sm` : `${MENU_DIVIDER} space-y-2 text-sm`}>
            {/* CIV-6894: the arrow hangs in the margin (its width and gap), so the name lines up with the links below. */}
            {back && (
              <AppLink data-contents-back to={back.href} aria-label={backLinkLabel(back.label)} className="-ml-4 flex items-center gap-1 text-[var(--accent)] hover:underline">
                <ChevronLeft aria-hidden className="h-3 w-3 shrink-0" />
                {back.label}
              </AppLink>
            )}
            {(links ?? []).map((link, i) => (
              <Fragment key={link.href}>
                {link.group && link.group !== links?.[i - 1]?.group && <p data-contents-group className={`${MENU_HEADING} pt-2`}>{link.group}</p>}
                {link.current ? <span aria-current="page" className={`${MENU_ENTRY} ${ACTIVE_ENTRY}`}>{link.label}</span> : (
                  <AppLink to={link.href} className="flex items-center gap-1 text-[var(--accent)] hover:underline">
                    {link.label}
                    <ChevronRight aria-hidden className="h-3 w-3 shrink-0" />
                  </AppLink>
                )}
              </Fragment>
            ))}
          </div>
  ) : null;
  // CIV-6102 (Ryan: "should this go underneath the on this page instead"): when the page's figures were read, as one
  // small quiet line under the menu's sections. On narrow screens the side menu is not shown, so the page shows the
  // same line under its title instead (the page renders that copy); this copy is wide screens only.
  // A divider sets it apart from the links above it (Ryan: "The spacing between these two could be better with a line between them").
  const updatedBox = updated ? (
          <p data-contents-updated className={`${linksBox || !single ? `${MENU_DIVIDER} ` : ''}hidden text-xs leading-5 text-[var(--text-muted)] lg:block`}>{updated}</p>
  ) : null;
  if (!boxed) {
    return linksBox || updatedBox ? (
      <nav aria-label={menuLabel} className={`mb-8 lg:sticky ${STICK_BELOW_HEADER} lg:mb-0 ${MENU_TOP}`}>{linksBox}{updatedBox}</nav>
    ) : null;
  }
  return (
    <nav aria-label={menuLabel} className={`mb-8 rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-btn)] p-4 lg:sticky ${STICK_BELOW_HEADER} lg:mb-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 ${MENU_TOP}`}>
      {title && (
        <a
          href="#"
          aria-label={pageTopLinkLabel(title)}
          tabIndex={titleVisible ? 0 : -1}
          onClick={goToTop}
          className={`absolute left-0 right-0 top-6 hidden truncate text-sm font-black text-[var(--text-primary)] transition-opacity hover:underline ${TRANSITION_SLOW} motion-reduce:transition-none lg:block ${titleVisible ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        >
          {title}
        </a>
      )}
      <details key={isDesktop ? 'desktop' : 'compact'} open={isDesktop} className="group">
        <summary className={`flex list-none items-center justify-between ${MENU_HEADING} lg:pointer-events-none lg:mb-2 [&::-webkit-details-marker]:hidden`}>
          {menuLabel}
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180 lg:hidden" aria-hidden="true" />
        </summary>
        {/*
          On wide screens the list scrolls inside its own box only once it is taller than the window allows (#1279,
          CIV-4893: never a short list, which must not move under the wheel), so the sticky box never outgrows the window
          and the page title above it stays pinned below the site header. The height leaves room for the site header, the
          box's offset and title space and "On this page" (11rem). The padding, taken back by negative margins, keeps the
          active item's left line and the focus outlines inside the box. A list that fits never scrolls and never
          fades, so nothing opens a faded band under "On this page" (CIV-4893).
        */}
        {!single && <div ref={listRef} style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined} className={`mt-2 grid gap-1.5 text-sm lg:-my-1 lg:-ml-[14px] lg:-mr-1 lg:block lg:max-h-[calc(100vh-11rem)] lg:space-y-2 lg:py-1 lg:pl-[14px] lg:pr-1 ${scrolls ? 'lg:overflow-y-auto lg:overflow-x-hidden lg:overscroll-contain' : 'lg:overflow-visible'}`}
          data-scrolls={scrolls ? 'true' : undefined}>
          {items.map((item) => (
            <a
              key={item.id}
              className={`${MENU_ENTRY} hover:underline ${item.id === active ? ACTIVE_ENTRY : 'border-transparent text-[var(--accent)]'}`}
              href={`#${item.id}`}
              aria-current={item.id === active ? 'location' : undefined}
              onClick={(event) => goTo(event, item.id)}
            >
              {item.label}
            </a>
          ))}
        </div>}
        {linksBox}
      </details>
      {updatedBox}
    </nav>
  );
}
