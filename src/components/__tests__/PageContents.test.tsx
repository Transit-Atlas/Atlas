import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backLinkLabel, pageTopLinkLabel } from '../../../shared/backLinks';
import { PAGE_NAMES } from '../../../shared/pageNames';
import PageContents, { activeSectionIndex, headingScrolledPast, listScrolls, LIST_SCROLL_SLACK_PX } from '../PageContents';

const ITEMS = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }, { id: 'three', label: 'Three' }];
const VIEWPORT = 800;

function renderWithSections() {
  return render(
    <main>
      <PageContents items={ITEMS} />
      {ITEMS.map(item => <section key={item.id} id={item.id}>{item.label} text</section>)}
    </main>,
  );
}

/** Place the sections (their tops relative to the window) and the page's scroll position, then fire a scroll. */
function scrollTo(tops: Record<string, number>, scrollTop = 500, scrollHeight = 10000) {
  for (const [id, top] of Object.entries(tops)) {
    document.getElementById(id)!.getBoundingClientRect = () => ({ top } as DOMRect);
  }
  Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: scrollTop });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: scrollHeight });
  act(() => { window.dispatchEvent(new Event('scroll')); });
}

const current = () => screen.queryAllByRole('link').filter(link => link.getAttribute('aria-current') === 'location').map(link => link.textContent);

describe('activeSectionIndex (#1275)', () => {
  it('is the last section whose top has passed the reading line', () => {
    expect(activeSectionIndex([-900, -100, 400], VIEWPORT, 5000)).toBe(1);
    expect(activeSectionIndex([-1200, 90, 700], VIEWPORT, 5000)).toBe(1);
  });

  it('keeps the earlier section while the next heading is still below the line', () => {
    expect(activeSectionIndex([-2000, 300], VIEWPORT, 5000)).toBe(0);
  });

  it('is null before the first section starts', () => {
    expect(activeSectionIndex([200, 900], VIEWPORT, 5000)).toBeNull();
  });

  it('counts a section whose heading landed under the header after a link or click', () => {
    expect(activeSectionIndex([-1192, 84], VIEWPORT, 5000)).toBe(1);
  });

  it('gives short sections near the end their turn, and the last section the very bottom', () => {
    const tops = [-3000, 200, 450, 650];
    expect(activeSectionIndex(tops, VIEWPORT, 5000)).toBe(0);
    expect(activeSectionIndex(tops, VIEWPORT, 600)).toBe(1);
    expect(activeSectionIndex(tops, VIEWPORT, 300)).toBe(2);
    expect(activeSectionIndex(tops, VIEWPORT, 0)).toBe(3);
  });
});

describe('PageContents scroll-spy', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    // Runs the frame at once; returns 0 so the hook sees no frame pending.
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (document.documentElement as unknown as Record<string, unknown>).scrollTop;
    delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight;
  });

  it('marks the section being read as the current location', () => {
    renderWithSections();
    expect(current()).toEqual([]);
    scrollTo({ one: 40, two: 900, three: 2000 });
    expect(current()).toEqual(['One']);
    scrollTo({ one: -900, two: 100, three: 1000 });
    expect(current()).toEqual(['Two']);
  });

  it('follows a jump that lands between two sections (#1275)', () => {
    renderWithSections();
    scrollTo({ one: 40, two: 900, three: 2000 });
    scrollTo({ one: -3000, two: -1500, three: 300 });
    expect(current()).toEqual(['Two']);
  });

  it('activates a clicked item right away and holds it while the page scrolls there', () => {
    renderWithSections();
    scrollTo({ one: 40, two: 900, three: 2000 });
    fireEvent.click(screen.getByRole('link', { name: 'Three' }));
    expect(current()).toEqual(['Three']);
    scrollTo({ one: -900, two: 100, three: 1000 });
    expect(current()).toEqual(['Three']);
  });

  it('activates the last section at the very bottom of the page', () => {
    renderWithSections();
    scrollTo({ one: -9000, two: -500, three: 600 }, 10000 - window.innerHeight);
    expect(current()).toEqual(['Three']);
  });

  it('clears the highlight back at the top of the page', () => {
    renderWithSections();
    scrollTo({ one: -900, two: 100, three: 1000 });
    expect(current()).toEqual(['Two']);
    scrollTo({ one: 300, two: 1300, three: 2300 }, 0);
    expect(current()).toEqual([]);
  });
});

// CIV-4893 (Ryan: "i scan scroll down/up inside the on this page table of contents right now which is odd"; 7 earlier
// reports): a list that fits never scrolls or fades inside its box; only one really taller than its room does.
describe('the list scrolls inside its box only when it is too tall (CIV-4893)', () => {
  const sizes = (scrollHeight: number, clientHeight: number) => {
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => clientHeight });
  };
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
  });
  const list = () => screen.getByRole('link', { name: 'One' }).parentElement!;

  it('a list a pixel or two over its box does not scroll', () => {
    expect(listScrolls(120, 120)).toBe(false);
    expect(listScrolls(120 + LIST_SCROLL_SLACK_PX, 120)).toBe(false);
    expect(listScrolls(121 + LIST_SCROLL_SLACK_PX, 120)).toBe(true);
  });
  it('renders a short list with no inner scroll and no fade', () => {
    sizes(122, 120);
    renderWithSections();
    expect(list().className).not.toMatch(/overflow-y-auto/);
    expect(list().className).toMatch(/lg:overflow-visible/);
    expect(list().style.maskImage ?? '').toBe('');
  });
  it('renders a list taller than its room as scrolling, with the fade at the edge that has more', () => {
    sizes(900, 400);
    renderWithSections();
    expect(list().className).toMatch(/lg:overflow-y-auto/);
    expect(list().getAttribute('data-scrolls')).toBe('true');
  });
});

// CIV-4893 (Ryan: "if i scroll slowly it doesnt appear only if i scroll fast does the page name appear"): the page title
// shows above the list once the heading scrolls up under the header, at any speed.
describe('the page title moves above the list at any scroll speed (CIV-4893)', () => {
  const HEADER = 72;
  const HEIGHT = 40;
  let fire: ((entries: unknown[]) => void) | null = null;
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: unknown[]) => void) { fire = cb; }
      observe() {}
      disconnect() {}
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); fire = null; });

  /** Moves the heading from `from` to `to` (its top, px from the window top) in `step` px steps; like a browser, the observer fires only when the heading crosses the header line. */
  const scrollHeading = (from: number, to: number, step: number) => {
    let was = from + HEIGHT > HEADER;
    for (let top = from; step > 0 ? top <= to : top >= to; top += step) {
      const is = top + HEIGHT > HEADER;
      if (is !== was) act(() => fire!([{ isIntersecting: is, boundingClientRect: { top }, rootBounds: { top: HEADER } }]));
      was = is;
    }
  };
  const renderPage = () => render(<main><h1>Analytics</h1><PageContents title="Analytics" items={ITEMS} /></main>);

  it('shows the title after a slow scroll, 2 px at a time', () => {
    renderPage();
    const shown = screen.getAllByText('Analytics').find(el => el.tagName === 'A')!;
    expect(shown.className).toMatch(/opacity-0/);
    scrollHeading(300, -200, -2);
    expect(shown.className).toMatch(/opacity-100/);
    scrollHeading(-200, 300, 2);
    expect(shown.className).toMatch(/opacity-0/);
  });
  it('shows it after a fast scroll too, and never for a heading below the window', () => {
    expect(headingScrolledPast({ isIntersecting: false, boundingClientRect: { top: -500 }, rootBounds: { top: HEADER } })).toBe(true);
    expect(headingScrolledPast({ isIntersecting: false, boundingClientRect: { top: HEADER - HEIGHT + 1 }, rootBounds: { top: HEADER } })).toBe(true);
    expect(headingScrolledPast({ isIntersecting: false, boundingClientRect: { top: 2000 }, rootBounds: { top: HEADER } })).toBe(false);
    expect(headingScrolledPast({ isIntersecting: true, boundingClientRect: { top: 100 }, rootBounds: { top: HEADER } })).toBe(false);
  });
});

// The page name above the list (Build stats and every page with "On this page") goes back to the top of the page.
describe('the page name in the side menu goes back to the top', () => {
  let reduceMotion = false;
  beforeEach(() => {
    reduceMotion = false;
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') ? reduceMotion : false, media: query, addEventListener() {}, removeEventListener() {} }));
    window.history.replaceState(null, '', '/analytics#two');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (document.documentElement as unknown as Record<string, unknown>).scrollTop;
    delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight;
    window.history.replaceState(null, '', '/');
  });
  const renderPage = () => render(
    <main>
      <h1>Analytics</h1>
      <PageContents title="Analytics" items={ITEMS} />
      {ITEMS.map(item => <section key={item.id} id={item.id}>{item.label} text</section>)}
    </main>,
  );
  const topLink = () => screen.getByRole('link', { name: pageTopLinkLabel('Analytics') });

  it('is a real link with the menu hover and hand cursor, named for going to the top', () => {
    renderPage();
    const link = topLink();
    expect(link.textContent).toBe('Analytics');
    expect(link.getAttribute('href')).toBe('#');
    expect(link.getAttribute('aria-hidden')).toBeNull();
    expect(link.className).toMatch(/hover:underline/);
    // CIV-6397: the hand cursor comes from the shared a[href] rule (styles/index.css), not a class on the link.
    expect(link.tagName).toBe('A');
  });

  it('scrolls smoothly to the top, drops the section from the address without a new history entry, clears the marked section and moves focus to the main heading', () => {
    renderPage();
    scrollTo({ one: -900, two: 100, three: 1000 });
    expect(current()).toEqual(['Two']);
    const pushState = vi.spyOn(window.history, 'pushState');
    fireEvent.click(topLink());
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(pushState).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
    expect(current()).toEqual([]);
    scrollTo({ one: -900, two: 100, three: 1000 });
    expect(current()).toEqual([]);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
  });

  it('scrolls at once when the reader prefers reduced motion', () => {
    renderPage();
    reduceMotion = true;
    fireEvent.click(topLink());
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });
});

// CIV-4925 (Ryan: "these back links could be in the table of contents like the tools is on the main one with the arrow
// pointing back instead"): a subpage's way back is an entry in the "On this page" list, the arrow pointing back.
describe('the back entry in the "On this page" list (CIV-4925)', () => {
  it('lists "← <parent page>" with the page links, saying "Back to <parent>" to screen readers', () => {
    render(<PageContents items={[{ id: 'a', label: 'A' }]} back={{ href: '/internal/mcp', label: PAGE_NAMES.mcpDocs }} />);
    const back = screen.getByRole('link', { name: backLinkLabel(PAGE_NAMES.mcpDocs) });
    expect(back.getAttribute('href')).toBe('/internal/mcp');
    expect(back.textContent).toBe(PAGE_NAMES.mcpDocs);
    expect(back.closest('[data-contents-links]')).not.toBeNull();
    expect(back.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });
  it('no page that uses the docs layout shows a standalone back link; it goes in the list', async () => {
    const { readFileSync } = await import('node:fs');
    const { execSync } = await import('node:child_process');
    const files = execSync('git grep -l "DocsPageLayout" -- "src/**/*.tsx"', { encoding: 'utf8' }).split('\n').filter(f => f && !f.includes('__tests__') && !f.endsWith('DocsPageLayout.tsx'));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect([f, /backLinkLabel\(|BACK_ARROW|\.back\}/.test(readFileSync(f, 'utf8'))]).toEqual([f, false]);
  });
});

// CIV-6102 (Ryan: "should this go underneath the on this page instead"): when the page's figures were read sits
// under the menu's sections as one small quiet line, wide screens only; the page shows the same line under its
// title where the side menu is not shown.
describe('when the figures were read, under the sections (CIV-6102)', () => {
  it('shows the one line under the section links, wide screens only', () => {
    const { container } = render(<PageContents items={ITEMS} links={[{ href: '/internal/mcp', label: 'MCP' }]} updated="Figures as of Dec 15, 2026, 9:05 AM." />);
    const line = container.querySelector('[data-contents-updated]');
    expect(line?.textContent).toBe('Figures as of Dec 15, 2026, 9:05 AM.');
    expect(line?.className).toMatch(/hidden/);
    expect(line?.className).toMatch(/lg:block/);
    expect(line?.className).toMatch(/text-xs/);
    expect(line?.className).toMatch(/text-\[var\(--text-muted\)\]/);
    const nav = container.querySelector('nav')!;
    expect(nav.textContent!.indexOf('Figures as of Dec 15')).toBeGreaterThan(nav.textContent!.indexOf('Three'));
    expect(nav.textContent!.indexOf('Figures as of Dec 15')).toBeGreaterThan(nav.textContent!.indexOf('MCP'));
  });

  it('shows it under a links-only menu too, and nothing when the page passes no line', () => {
    const { container, rerender } = render(<PageContents items={[{ id: 'a', label: 'A' }]} links={[{ href: '/internal/mcp', label: 'MCP' }]} updated="Figures as of Dec 15, 2026, 9:05 AM." />);
    expect(container.querySelector('[data-contents-updated]')?.textContent).toBe('Figures as of Dec 15, 2026, 9:05 AM.');
    rerender(<PageContents items={ITEMS} />);
    expect(container.querySelector('[data-contents-updated]')).toBeNull();
  });

  it('a line sets "Figures as of …" apart from the links above it, and none is drawn with nothing above (CIV-6254)', () => {
    const updated = 'Figures as of Dec 15, 2026, 9:05 AM.';
    const links = [{ href: '/internal', label: 'Internal' }];
    const classOf = (menu: React.ReactElement) => {
      const { container, unmount } = render(menu);
      const name = container.querySelector('[data-contents-updated]')!.className;
      unmount();
      return name;
    };
    for (const menu of [<PageContents items={ITEMS} links={links} updated={updated} />, <PageContents items={ITEMS} updated={updated} />, <PageContents items={[]} links={links} updated={updated} />]) {
      expect(classOf(menu)).toMatch(/\bmt-3 border-t .*\bpt-3\b/);
    }
    expect(classOf(<PageContents items={[]} updated={updated} />)).not.toMatch(/border-t/);
  });

  it('the shared words: "Figures as of <when>.", the words Ryan saw and moved ("Figures as of Dec 15, 2026, 7:41 PM."), and plain words when the moment is missing', async () => {
    const { figuresUpdatedLine } = await import('../../../shared/dateText');
    expect(figuresUpdatedLine('Dec 15, 2026, 9:05 AM')).toBe('Figures as of Dec 15, 2026, 9:05 AM.');
    expect(figuresUpdatedLine(null)).toBe('Figures as of: time not recorded.');
    expect(figuresUpdatedLine(undefined)).toBe('Figures as of: time not recorded.');
  });
});

// Ryan, on the Generate page's menu: "No need for the on this page on this page bc there is only 1 thing".
describe('a page with one heading (CIV-4996)', () => {
  it('shows only the links to the other pages, without "On this page" and its one entry', () => {
    const { container } = render(<PageContents items={[{ id: "generate", label: "Generate" }]} links={[{ href: "/internal/mcp", label: "MCP" }, { href: "/internal/mcp/tools", label: "Tools" }]} />);
    expect(container.textContent).not.toContain('On this page');
    expect(container.querySelector('a[href="#generate"]')).toBeNull();
    expect(container.querySelectorAll('[data-contents-links] a')).toHaveLength(2);
  });
});
