import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createHash } from 'node:crypto';
import type { ComponentType } from 'react';
import AgencyPage from '../AgencyPage';
import { MissingPage, useEmbeddedPageData } from '../pageShell';
import AreaPage from '../AreaPage';
import RegionPage from '../RegionPage';
import { devAgencyPageData } from '../agencyPageDevData';
import { devAreaPageData } from '../areaPageDevData';
import { devRegionPageData } from '../regionPageDevData';
import { AGENCY_DATA_SCRIPT_ID } from '../../../shared/agencyPages/page';
import { AREA_DATA_SCRIPT_ID } from '../../../shared/areaPages';
import { REGION_DATA_SCRIPT_ID } from '../../../shared/regionPages';

// The dev server's area configs come from a glob that finds nothing under vitest, so the area dev lookup gets one config.
vi.mock('../devAreaConfigs', async () => ({
  DEV_AREA_CONFIGS: [(await import('../../../config/areas/austin.json')).default],
}));

// CIV-5347: the Area, Region and Agency pages share one read-and-lookup shell. Every page renders the same HTML in each
// state as before the fold: blank while the dev lookup runs, not found, and the page itself, whether its data came from a
// prop (the prerender), the JSON embedded next to the app root (the browser) or the dev-server lookup. The literals
// below (the blank HTML, each not-found page's title and hash, each page's title) were taken from the code before the fold.
const BLANK = '<main class="min-h-screen bg-[var(--bg-app)]" aria-busy="true"></main>';

interface Case {
  name: string;
  Page: ComponentType<{ data?: unknown }>;
  scriptId: string;
  slug: string;
  data: unknown;
  h1: string;
  notFoundH1: string;
  /** sha256 of the not-found page's HTML (its year in the footer replaced), taken before the fold; re-pinned for the Research link the header and footer show once a story is published (CIV-5482). */
  notFoundSha: string;
}

const CASES: Case[] = [
  { name: 'AreaPage', Page: AreaPage as Case['Page'], scriptId: AREA_DATA_SCRIPT_ID, slug: 'austin', data: devAreaPageData('austin'), h1: 'Austin Area', notFoundH1: 'No Page for This Area', notFoundSha: '38520c6bfa1f1540f95f51c061f2518809deebe50c4c07e1a67fc07027e18c8d' },
  { name: 'RegionPage', Page: RegionPage as Case['Page'], scriptId: REGION_DATA_SCRIPT_ID, slug: 'ohio', data: devRegionPageData('ohio'), h1: 'Ohio', notFoundH1: 'No Page for This Region', notFoundSha: 'e2d4e06a418f297751b04e00ff10654e84e572d595bd3f7a60e09e2bdfbc7e7f' },
  { name: 'AgencyPage', Page: AgencyPage as Case['Page'], scriptId: AGENCY_DATA_SCRIPT_ID, slug: 'gcrta', data: devAgencyPageData('gcrta'), h1: 'GCRTA', notFoundH1: 'No Page for This Agency', notFoundSha: '719375ee8ef8e3de36b01d6339d74e5191be146620dda9f610d6d9391dcffbff' },
];

function mount(Page: Case['Page'], slug: string, data?: unknown) {
  return render(
    <MemoryRouter initialEntries={[`/x/${slug}`]}>
      <Routes><Route path="/x/:slug" element={<Page data={data} />} /></Routes>
    </MemoryRouter>,
  );
}

function embed(id: string, data: unknown) {
  const s = document.createElement('script');
  s.type = 'application/json';
  s.id = id;
  s.textContent = JSON.stringify(data);
  document.body.appendChild(s);
}

const sha = (html: string) => createHash('sha256').update(html.replace(/© \d{4}/, '© YYYY')).digest('hex');
const settled = (el: HTMLElement) => waitFor(() => expect(el.innerHTML).not.toContain('aria-busy'));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  document.body.innerHTML = '';
});

describe.each(CASES)('$name shell (CIV-5347)', c => {
  it('has the data these states are checked against', () => {
    expect(c.data).toBeTruthy();
  });

  it('renders the page from a prop, from the embedded JSON and from the dev lookup alike', async () => {
    const fromProp = mount(c.Page, c.slug, c.data);
    const html = fromProp.container.innerHTML;
    expect(fromProp.container.querySelector('h1')?.textContent).toBe(c.h1);
    expect(html).not.toContain('aria-busy');
    cleanup();

    embed(c.scriptId, c.data);
    const fromEmbedded = mount(c.Page, c.slug);
    expect(fromEmbedded.container.innerHTML).toBe(html);
    cleanup();
    document.body.innerHTML = '';

    const fromLookup = mount(c.Page, c.slug);
    expect(fromLookup.container.innerHTML).toBe(BLANK);
    await settled(fromLookup.container);
    expect(fromLookup.container.innerHTML).toBe(html);
  });

  it('is blank while the dev lookup runs, then says not found', async () => {
    const { container } = mount(c.Page, 'no-such-page');
    expect(container.innerHTML).toBe(BLANK);
    await settled(container);
    expect(container.querySelector('h1')?.textContent).toBe(c.notFoundH1);
    expect(sha(container.innerHTML)).toBe(c.notFoundSha);
  });

  it('says not found at once outside the dev server, with no blank state', () => {
    vi.stubEnv('DEV', false);
    const { container } = mount(c.Page, 'no-such-page');
    expect(sha(container.innerHTML)).toBe(c.notFoundSha);
    cleanup();
    // Embedded JSON that belongs to another slug does not count.
    embed(c.scriptId, c.data);
    const other = mount(c.Page, 'no-such-page');
    expect(sha(other.container.innerHTML)).toBe(c.notFoundSha);
    cleanup();
    const own = mount(c.Page, c.slug);
    expect(own.container.querySelector('h1')?.textContent).toBe(c.h1);
  });
});

// The shared helpers on their own, with the values the three pages had before they were folded into them.
describe('pageShell helpers (CIV-5347)', () => {
  const none = () => null;
  const never = () => new Promise<null>(() => {});

  it('starts from the prop, then the embedded read, and is looked up at once when it has data', () => {
    const fromProp = renderHook(() => useEmbeddedPageData({ n: 1 }, 'a', () => ({ n: 2 }), never));
    expect(fromProp.result.current).toEqual({ data: { n: 1 }, lookedUp: true });
    const fromRead = renderHook(() => useEmbeddedPageData<{ n: number }>(undefined, 'a', slug => ({ n: slug === 'a' ? 2 : 3 }), never));
    expect(fromRead.result.current).toEqual({ data: { n: 2 }, lookedUp: true });
  });

  it('with no data waits for the dev lookup (dev server) and gives the loaded data', async () => {
    const load = vi.fn((slug: string | undefined) => Promise.resolve({ slug }));
    const { result } = renderHook(() => useEmbeddedPageData<{ slug?: string }>(undefined, 'b', none, load));
    expect(result.current).toEqual({ data: null, lookedUp: false });
    await waitFor(() => expect(result.current).toEqual({ data: { slug: 'b' }, lookedUp: true }));
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('b');
  });

  it('with no data and no dev lookup answer is looked up, with nothing found', async () => {
    const { result } = renderHook(() => useEmbeddedPageData<object>(undefined, 'c', none, () => Promise.resolve(null)));
    await waitFor(() => expect(result.current).toEqual({ data: null, lookedUp: true }));
  });

  it('never runs the dev lookup outside the dev server', () => {
    vi.stubEnv('DEV', false);
    const load = vi.fn(never);
    const { result } = renderHook(() => useEmbeddedPageData<object>(undefined, 'd', none, load));
    expect(result.current).toEqual({ data: null, lookedUp: true });
    expect(load).not.toHaveBeenCalled();
  });

  it('MissingPage is blank until the lookup has finished, then the not-found page', () => {
    expect(render(<MissingPage lookedUp={false} title="Any title" />).container.innerHTML).toBe(BLANK);
    cleanup();
    const found = render(<MemoryRouter><MissingPage lookedUp title="no page here" /></MemoryRouter>).container;
    expect(found.querySelector('h1')?.textContent).toBe('No Page Here');
    expect(found.querySelector('p')?.textContent).toBe('This address has no frequency page.');
    expect(found.querySelector('div.mt-6 a[href="/"]')?.textContent).toBe('Try Atlas');
  });
});
